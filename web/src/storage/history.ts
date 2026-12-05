import { useSyncExternalStore } from 'react';
import { getDb, type HistoryEntry } from './db';

export type { HistoryEntry };

/** 最多保留的条数；超出后从最旧的开始删（音频占空间，不设上限会把浏览器配额吃光）。 */
export const MAX_HISTORY = 300;

export interface HistoryState {
  entries: HistoryEntry[];
  loaded: boolean;
  error: string | null;
}

let state: HistoryState = { entries: [], loaded: false, error: null };
const listeners = new Set<() => void>();
let loading: Promise<void> | null = null;

function emit(): void {
  for (const listener of listeners) listener();
}

function setState(next: HistoryState): void {
  state = next;
  emit();
}

async function refresh(): Promise<void> {
  const db = await getDb();
  const entries = await db.getAll('history');
  entries.sort((a, b) => b.createdAt - a.createdAt);
  setState({ entries, loaded: true, error: null });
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

function getSnapshot(): HistoryState {
  return state;
}

export function useHistory(): HistoryState {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

async function prune(): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(['history', 'historyAudio'], 'readwrite');
  const store = tx.objectStore('history');
  let excess = (await store.count()) - MAX_HISTORY;
  const removed: string[] = [];
  if (excess > 0) {
    let cursor = await store.index('byCreatedAt').openCursor();
    while (cursor && excess > 0) {
      const key = String(cursor.primaryKey);
      await Promise.all([tx.objectStore('historyAudio').delete(key), store.delete(key)]);
      removed.push(key);
      excess -= 1;
      cursor = await cursor.continue();
    }
  }
  await tx.done;
  if (removed.length) {
    setState({ ...state, entries: state.entries.filter((item) => !removed.includes(item.id)) });
  }
}

export async function addHistory(entry: HistoryEntry, audio: Blob): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(['history', 'historyAudio'], 'readwrite');
  await tx.objectStore('history').put(entry);
  await tx.objectStore('historyAudio').put(audio, entry.id);
  await tx.done;
  const others = state.entries.filter((item) => item.id !== entry.id);
  setState({ ...state, entries: [entry, ...others], loaded: true });
  void prune();
}

export async function removeHistory(id: string): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(['history', 'historyAudio'], 'readwrite');
  await tx.objectStore('history').delete(id);
  await tx.objectStore('historyAudio').delete(id);
  await tx.done;
  setState({ ...state, entries: state.entries.filter((item) => item.id !== id) });
}

/** 修改一条记录的元数据（例如星标）；音频不受影响。 */
export async function patchHistory(id: string, changes: Partial<Omit<HistoryEntry, 'id'>>): Promise<void> {
  const db = await getDb();
  const current = await db.get('history', id);
  if (!current) throw new Error(`记录不存在：${id}`);
  const next: HistoryEntry = { ...current, ...changes, id };
  await db.put('history', next);
  setState({ ...state, entries: state.entries.map((item) => (item.id === id ? next : item)) });
}

export async function clearHistory(): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(['history', 'historyAudio'], 'readwrite');
  await tx.objectStore('history').clear();
  await tx.objectStore('historyAudio').clear();
  await tx.done;
  setState({ ...state, entries: [], loaded: true });
}

export async function getHistoryAudio(id: string): Promise<Blob | undefined> {
  const db = await getDb();
  return db.get('historyAudio', id);
}

export interface HistoryImportItem {
  entry: HistoryEntry;
  audio: Blob;
}

export async function replaceAllHistory(items: HistoryImportItem[]): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(['history', 'historyAudio'], 'readwrite');
  await tx.objectStore('history').clear();
  await tx.objectStore('historyAudio').clear();
  for (const item of items) {
    await tx.objectStore('history').put(item.entry);
    await tx.objectStore('historyAudio').put(item.audio, item.entry.id);
  }
  await tx.done;
  await refresh();
  void prune();
}
