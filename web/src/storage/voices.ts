import { useSyncExternalStore } from 'react';
import { getDb, type LocalVoice } from './db';

export interface VoiceState {
  voices: LocalVoice[];
  loaded: boolean;
  error: string | null;
}

// 元数据全部缓存在内存里（数量少、体积小）；音频 Blob 留在 IndexedDB，用到时再取。
let state: VoiceState = { voices: [], loaded: false, error: null };
const listeners = new Set<() => void>();
let loading: Promise<void> | null = null;

function emit(): void {
  for (const listener of listeners) listener();
}

function setState(next: VoiceState): void {
  state = next;
  emit();
}

function sortByUpdated(list: LocalVoice[]): LocalVoice[] {
  return [...list].sort((a, b) => b.updatedAt - a.updatedAt);
}

async function refresh(): Promise<void> {
  const db = await getDb();
  const voices = await db.getAll('voices');
  setState({ voices: sortByUpdated(voices), loaded: true, error: null });
}

function ensureLoaded(): Promise<void> {
  if (state.loaded) return Promise.resolve();
  if (!loading) {
    loading = refresh()
      .catch((error: unknown) => {
        setState({ ...state, error: error instanceof Error ? error.message : String(error) });
      })
      .finally(() => {
        loading = null;
      });
  }
  return loading;
}

function subscribe(callback: () => void): () => void {
  listeners.add(callback);
  void ensureLoaded();
  return () => {
    listeners.delete(callback);
  };
}

function getSnapshot(): VoiceState {
  return state;
}

export function useVoices(): VoiceState {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

function upsertCached(voice: LocalVoice): void {
  const others = state.voices.filter((item) => item.id !== voice.id);
  setState({ ...state, voices: sortByUpdated([...others, voice]), loaded: true });
}

/** 新增或整体替换一个音色，并写入它的样本音频。 */
export async function putVoice(voice: LocalVoice, audio: Blob): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(['voices', 'voiceAudio'], 'readwrite');
  await tx.objectStore('voices').put(voice);
  await tx.objectStore('voiceAudio').put(audio, voice.id);
  await tx.done;
  upsertCached(voice);
}

export async function patchVoice(id: string, changes: Partial<Omit<LocalVoice, 'id'>>): Promise<LocalVoice> {
  const db = await getDb();
  const current = await db.get('voices', id);
  if (!current) throw new Error(`音色不存在：${id}`);
  const next: LocalVoice = { ...current, ...changes, id, updatedAt: Date.now() };
  await db.put('voices', next);
  upsertCached(next);
  return next;
}

export async function removeVoice(id: string): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(['voices', 'voiceAudio'], 'readwrite');
  await tx.objectStore('voices').delete(id);
  await tx.objectStore('voiceAudio').delete(id);
  await tx.done;
  setState({ ...state, voices: state.voices.filter((item) => item.id !== id) });
}

export async function getVoice(id: string): Promise<LocalVoice | undefined> {
  await ensureLoaded();
  return state.voices.find((item) => item.id === id);
}

export async function getVoiceAudio(id: string): Promise<Blob | undefined> {
  const db = await getDb();
  return db.get('voiceAudio', id);
}

export interface VoiceImportItem {
  voice: LocalVoice;
  audio: Blob;
}

export async function clearVoices(): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(['voices', 'voiceAudio'], 'readwrite');
  await tx.objectStore('voices').clear();
  await tx.objectStore('voiceAudio').clear();
  await tx.done;
  setState({ ...state, voices: [], loaded: true });
}

export async function replaceAllVoices(items: VoiceImportItem[]): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(['voices', 'voiceAudio'], 'readwrite');
  await tx.objectStore('voices').clear();
  await tx.objectStore('voiceAudio').clear();
  for (const item of items) {
    await tx.objectStore('voices').put(item.voice);
    await tx.objectStore('voiceAudio').put(item.audio, item.voice.id);
  }
  await tx.done;
  await refresh();
}
