import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { AudioFormat, Mp3Bitrate, ProviderId, VoiceKind } from '../providers/types';

/** 音色库里的一个音色（元数据；音频单独存在 voiceAudio 里，列表加载时不占内存）。 */
export interface LocalVoice {
  id: string;
  name: string;
  /** sample = 从音频样本克隆；design = 由文字描述设计出来。 */
  kind: 'sample' | 'design';
  /** sample：备注；design：音色描述（MiMo voicedesign 需要原文）。 */
  description: string;
  /** 样本里实际说的话。Fish 建模时可选提供，能提升发音准确度。 */
  transcript: string;
  durationMs: number;
  /** MiMo 只接受 mp3 / wav 样本，所以保存时统一归一成这两种。 */
  audioFormat: 'mp3' | 'wav';
  sizeBytes: number;
  /** 已创建的 Fish 持久模型 ID。首次在 Fish 上使用时自动创建。 */
  fishModelId?: string;
  createdAt: number;
  updatedAt: number;
}

/** 一条生成历史（元数据；音频单独存在 historyAudio 里）。 */
export interface HistoryEntry {
  id: string;
  createdAt: number;
  provider: ProviderId;
  model: string;
  voiceKind: VoiceKind;
  voiceId: string;
  voiceName: string;
  text: string;
  style: string;
  format: AudioFormat;
  sampleRate?: number;
  mp3Bitrate?: Mp3Bitrate;
  speed?: number;
  /** 合成时使用的 Fish 模型（仅 Fish）。 */
  fishModel?: string;
  durationMs: number;
  elapsedMs: number;
  sizeBytes: number;
  mime: string;
  /** 星标。创作台里给 Take 点星会同步到这里；没有这个字段的旧记录视为未星标。 */
  favorite?: boolean;
}

interface WorkbenchDB extends DBSchema {
  voices: {
    key: string;
    value: LocalVoice;
  };
  voiceAudio: {
    key: string;
    value: Blob;
  };
  history: {
    key: string;
    value: HistoryEntry;
    indexes: { byCreatedAt: number };
  };
  historyAudio: {
    key: string;
    value: Blob;
  };
}

const DB_NAME = 'tts-workbench';
const DB_VERSION = 1;

let dbPromise: Promise<IDBPDatabase<WorkbenchDB>> | null = null;

export function getDb(): Promise<IDBPDatabase<WorkbenchDB>> {
  if (!dbPromise) {
    dbPromise = openDB<WorkbenchDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        db.createObjectStore('voices', { keyPath: 'id' });
        db.createObjectStore('voiceAudio');
        db.createObjectStore('history', { keyPath: 'id' }).createIndex('byCreatedAt', 'createdAt');
        db.createObjectStore('historyAudio');
      },
    });
  }
  return dbPromise;
}

export interface StorageUsage {
  usageBytes: number;
  quotaBytes: number;
}

/** 浏览器给本站的空间用量。非安全上下文（例如通过 IP 访问的 http）下拿不到，返回 null。 */
export async function getStorageUsage(): Promise<StorageUsage | null> {
  if (typeof navigator === 'undefined' || !navigator.storage?.estimate) return null;
  try {
    const estimate = await navigator.storage.estimate();
    return { usageBytes: estimate.usage ?? 0, quotaBytes: estimate.quota ?? 0 };
  } catch {
    return null;
  }
}
