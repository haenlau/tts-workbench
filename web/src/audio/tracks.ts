import { truncate } from '../lib/format';
import { PROVIDER_NAMES } from '../providers/presets';
import { getHistoryAudio, type HistoryEntry } from '../storage/history';
import { historyAudioFilename } from './download';
import { playTrack, type Playable } from './player';

export const historyTrackId = (id: string): string => `history:${id}`;

/**
 * 音频库里的一条记录在播放队列里的样子：先只带元数据，轮到它时才去 IndexedDB 取音频。
 * 时长和波形不在这里算，播放器会按需解码，免得点播放时先等一段解码。
 */
function historyStub(entry: HistoryEntry): Playable {
  return {
    id: historyTrackId(entry.id),
    title: truncate(entry.text, 40),
    subtitle: `${PROVIDER_NAMES[entry.provider]} · ${entry.voiceName}`,
    provider: entry.provider,
    format: entry.format,
    filename: historyAudioFilename(entry),
    durationMs: entry.durationMs,
    load: async () => {
      const blob = await getHistoryAudio(entry.id);
      return blob ? { ...historyStub(entry), blob } : null;
    },
  };
}

/** 在全局播放器里播放一条音频库记录。传入 list 后，上一轨 / 下一轨就在这份列表里切换。 */
export async function playHistoryEntry(entry: HistoryEntry, list?: HistoryEntry[]): Promise<boolean> {
  const track = await historyStub(entry).load?.();
  if (!track) return false;
  playTrack(track, list?.map(historyStub));
  return true;
}
