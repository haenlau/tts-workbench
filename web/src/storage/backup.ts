import { strFromU8, strToU8, unzip, zip, type Unzipped } from 'fflate';
import { toBlob } from '../lib/bytes';
import { getDb, type HistoryEntry, type LocalVoice } from './db';
import { addHistory, replaceAllHistory, type HistoryImportItem } from './history';
import { putVoice, replaceAllVoices, type VoiceImportItem } from './voices';

const MANIFEST = 'manifest.json';
const VOICES_JSON = 'voices.json';
const HISTORY_JSON = 'history.json';
const voiceAudioPath = (id: string): string => `audio/voices/${id}`;
const historyAudioPath = (id: string): string => `audio/history/${id}`;

/**
 * 导出全部数据为一个 ZIP：三个 JSON（清单、音色元数据、历史元数据）加每段音频各一个文件。
 * 压缩等级用 0（只打包不压缩）——音频本身已经压缩过，再压只会白白消耗时间。
 */
export async function exportBackup(): Promise<Blob> {
  const db = await getDb();
  const voices = await db.getAll('voices');
  const entries = await db.getAll('history');
  const files: Record<string, Uint8Array> = {
    [MANIFEST]: strToU8(
      JSON.stringify({
        app: 'tts-workbench',
        version: 1,
        exportedAt: new Date().toISOString(),
        voices: voices.length,
        history: entries.length,
      }),
    ),
    [VOICES_JSON]: strToU8(JSON.stringify(voices)),
    [HISTORY_JSON]: strToU8(JSON.stringify(entries)),
  };
  for (const voice of voices) {
    const audio = await db.get('voiceAudio', voice.id);
    if (audio) files[voiceAudioPath(voice.id)] = new Uint8Array(await audio.arrayBuffer());
  }
  for (const entry of entries) {
    const audio = await db.get('historyAudio', entry.id);
    if (audio) files[historyAudioPath(entry.id)] = new Uint8Array(await audio.arrayBuffer());
  }

  const archive = await new Promise<Uint8Array>((resolve, reject) => {
    zip(files, { level: 0 }, (error, data) => {
      if (error) reject(new Error(`打包失败：${error.message}`));
      else resolve(data);
    });
  });
  return toBlob([archive], 'application/zip');
}

function parseList<T>(files: Unzipped, name: string): T[] {
  const bytes = files[name];
  if (!bytes) throw new Error(`备份里缺少 ${name}，这不是有效的备份文件。`);
  const parsed: unknown = JSON.parse(strFromU8(bytes));
  if (!Array.isArray(parsed)) throw new Error(`${name} 的内容格式不正确。`);
  return parsed as T[];
}

function audioOf(files: Unzipped, path: string, type: string): Blob | null {
  const bytes = files[path];
  return bytes ? toBlob([bytes], type) : null;
}

export interface BackupSummary {
  voices: number;
  history: number;
}

/** 导入备份。replace = 清空现有数据后覆盖；merge = 追加，ID 相同的记录会被备份里的覆盖。 */
export async function importBackup(file: Blob, mode: 'replace' | 'merge'): Promise<BackupSummary> {
  const data = new Uint8Array(await file.arrayBuffer());
  const files = await new Promise<Unzipped>((resolve, reject) => {
    unzip(data, (error, out) => {
      if (error) reject(new Error(`解压失败：${error.message}`));
      else resolve(out);
    });
  });
  if (!files[MANIFEST]) throw new Error('这不是 Air1（tts-workbench）导出的备份文件。');

  const voices = parseList<LocalVoice>(files, VOICES_JSON);
  const entries = parseList<HistoryEntry>(files, HISTORY_JSON);

  // 缺少音频文件的记录直接跳过：只有元数据没有声音的条目没有意义
  const voiceItems: VoiceImportItem[] = [];
  for (const voice of voices) {
    if (typeof voice?.id !== 'string') continue;
    const audio = audioOf(files, voiceAudioPath(voice.id), voice.audioFormat === 'mp3' ? 'audio/mpeg' : 'audio/wav');
    if (audio) voiceItems.push({ voice, audio });
  }
  const historyItems: HistoryImportItem[] = entries
    .filter((entry) => typeof entry?.id === 'string')
    .map((entry) => ({ entry, audio: audioOf(files, historyAudioPath(entry.id), entry.mime || 'application/octet-stream') }))
    .filter((item): item is HistoryImportItem => item.audio !== null);

  if (mode === 'replace') {
    await replaceAllVoices(voiceItems);
    await replaceAllHistory(historyItems);
  } else {
    for (const item of voiceItems) await putVoice(item.voice, item.audio);
    // 从旧到新写入，这样超出上限被裁掉的是最旧的记录
    const oldestFirst = [...historyItems].sort((a, b) => a.entry.createdAt - b.entry.createdAt);
    for (const item of oldestFirst) await addHistory(item.entry, item.audio);
  }
  return { voices: voiceItems.length, history: historyItems.length };
}
