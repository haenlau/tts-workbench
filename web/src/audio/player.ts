import { useEffect, useState, useSyncExternalStore } from 'react';
import { clamp } from '../lib/format';
import type { AudioFormat, ProviderId } from '../providers/types';
import { analyzeBlob } from './decode';

/**
 * 可以交给全局播放器的一段音频：本地 Blob 或远程地址。
 * 整个应用只有这一个播放器（底部常驻），所以切页面不会打断声音。
 */
export interface Playable {
  /** 会话内唯一。同一个 id 再次播放会复用队列里的那一条，不会越积越多。 */
  id: string;
  title: string;
  /** 副标题，例如“MiMo · 冰糖”。 */
  subtitle?: string;
  provider?: ProviderId;
  blob?: Blob;
  url?: string;
  format?: AudioFormat;
  /** 下载时用的文件名；没有 Blob 的远程音频不能下载。 */
  filename?: string;
  /** 已知的时长（毫秒）与波形峰值（0–1）。给了就直接用，省一次解码。 */
  durationMs?: number;
  peaks?: number[];
  /** 队列里还没带上音频的条目（例如音频库列表）靠它按需取出 Blob。 */
  load?: () => Promise<Playable | null>;
}

export interface PlayerState {
  /** 本次会话里播放过的音频；“上一轨 / 下一轨”在这份列表里移动。 */
  queue: Playable[];
  currentId: string | null;
  playing: boolean;
  status: 'idle' | 'loading' | 'ready' | 'error';
  error: string | null;
  rate: number;
  volume: number;
}

interface Clock {
  timeMs: number;
  durationMs: number;
}

export interface TrackInfo {
  peaks: number[] | null;
  durationMs: number;
}

export const RATES = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;

/** 队列再长也只留这么多条，避免把整段音频都攥在内存里。 */
const MAX_QUEUE = 60;
// PCM 是不带容器的裸采样数据，浏览器放不了
const RAW_STREAM_MIME = 'application/octet-stream';

let state: PlayerState = {
  queue: [],
  currentId: null,
  playing: false,
  status: 'idle',
  error: null,
  rate: 1,
  volume: 1,
};
let clock: Clock = { timeMs: 0, durationMs: 0 };
const listeners = new Set<() => void>();

let audio: HTMLAudioElement | null = null;
// 轨道 ID → 上次给这条轨道生成的 Blob 地址。同一个 ID 可能带上新的音频（每次试听都是重新合成的），
// 所以连 Blob 一起记：对不上就重新生成，否则会放出上一次的旧声音。
const objectUrls = new Map<string, { blob: Blob; url: string }>();
let frame = 0;
let lastTick = 0;
// 每开始一次播放加一；上一次播放留下的异步结果（play() 被拒绝）凭它作废
let session = 0;

function emit(): void {
  for (const listener of listeners) listener();
}

function set(patch: Partial<PlayerState>): void {
  state = { ...state, ...patch };
  emit();
}

function tick(patch: Partial<Clock>): void {
  clock = { ...clock, ...patch };
  emit();
}

function subscribe(callback: () => void): () => void {
  listeners.add(callback);
  return () => {
    listeners.delete(callback);
  };
}

const getState = (): PlayerState => state;
const getClock = (): Clock => clock;

/** 播放器状态（不含进度）。进度单独放在 usePlayerClock 里，播放时每一帧只刷新真正需要它的组件。 */
export function usePlayer(): PlayerState {
  return useSyncExternalStore(subscribe, getState, getState);
}

export function usePlayerClock(): Clock {
  return useSyncExternalStore(subscribe, getClock, getClock);
}

/**
 * 一段音频的时长和波形。Playable 自带就直接用；本地 Blob 解码一次算出来；
 * 远程地址读不到内容（跨域），波形为 null。
 * 解析结果按轨道 ID 记在状态里，只有第一次算出来才触发一次更新——
 * 这样即使调用方每次渲染都传入新建的轨道对象，也不会来回重渲染。
 */
export function useTrackInfo(track: Playable | null | undefined): TrackInfo {
  const ownPeaks = track?.peaks ?? null;
  const ownDurationMs = track?.durationMs ?? 0;
  const id = track?.id ?? '';
  const blob = track?.blob;
  const [computed, setComputed] = useState<{ id: string; peaks: number[]; durationMs: number } | null>(null);

  useEffect(() => {
    if (!blob || ownPeaks) return;
    let cancelled = false;
    void analyzeBlob(blob).then((analysis) => {
      if (cancelled || !analysis) return;
      setComputed((previous) =>
        previous?.id === id && previous.peaks === analysis.peaks ? previous : { id, peaks: analysis.peaks, durationMs: analysis.durationMs },
      );
    });
    return () => {
      cancelled = true;
    };
  }, [id, blob, ownPeaks]);

  const ready = computed?.id === id ? computed : null;
  return {
    peaks: ownPeaks ?? ready?.peaks ?? null,
    durationMs: ownDurationMs || ready?.durationMs || 0,
  };
}

function reportPlayFailure(reason: unknown): void {
  const detail = reason instanceof Error ? reason.message : String(reason);
  stopLoop();
  set({ playing: false, status: 'error', error: `浏览器无法开始播放：${detail}` });
}

function syncTime(): void {
  if (audio) tick({ timeMs: audio.currentTime * 1000 });
}

function syncDuration(): void {
  if (!audio) return;
  tick({ durationMs: Number.isFinite(audio.duration) ? audio.duration * 1000 : 0 });
}

function startLoop(): void {
  cancelAnimationFrame(frame);
  lastTick = 0;
  const step = (now: number) => {
    frame = requestAnimationFrame(step);
    // 约 30 帧/秒：波形跟得上，又不至于每帧都重绘
    if (now - lastTick < 33) return;
    lastTick = now;
    syncTime();
  };
  frame = requestAnimationFrame(step);
}

function stopLoop(): void {
  cancelAnimationFrame(frame);
}

function ensureAudio(): HTMLAudioElement {
  if (audio) return audio;
  const el = new Audio();
  el.preload = 'auto';
  el.addEventListener('play', () => {
    set({ playing: true });
    startLoop();
  });
  // 真正出声了才算就绪；重试成功后要把上一次的报错清掉
  el.addEventListener('playing', () => set({ status: 'ready', error: null }));
  el.addEventListener('pause', () => {
    set({ playing: false });
    stopLoop();
    syncTime();
  });
  // 自然播完时浏览器先派发 pause 再派发 ended；这里把进度钉在末尾，再按播放就从头来
  el.addEventListener('ended', () => {
    set({ playing: false });
    stopLoop();
    tick({ timeMs: clock.durationMs });
  });
  el.addEventListener('durationchange', syncDuration);
  el.addEventListener('timeupdate', syncTime);
  // 换了资源以后，旧资源迟到的 error 事件里 el.error 已经被清空，不会误报
  el.addEventListener('error', () => {
    if (el.error) {
      stopLoop();
      set({ playing: false, status: 'error', error: '浏览器无法播放这段音频，可能是网络不通或格式不支持。' });
    }
  });
  audio = el;
  return el;
}

function sourceOf(track: Playable): string | null {
  if (track.url) return track.url;
  if (!track.blob) return null;
  const cached = objectUrls.get(track.id);
  if (cached?.blob === track.blob) return cached.url;
  if (cached) URL.revokeObjectURL(cached.url);
  const url = URL.createObjectURL(track.blob);
  objectUrls.set(track.id, { blob: track.blob, url });
  return url;
}

/** 更新播放队列：去重、限长，并保证 keep 这一条一定在里面；被挤出队列的条目顺手释放临时 URL。 */
function setQueue(next: Playable[], keep: Playable): void {
  let queue = next.slice(0, MAX_QUEUE);
  if (!queue.some((item) => item.id === keep.id)) queue = [...queue.slice(0, MAX_QUEUE - 1), keep];
  for (const [id, entry] of objectUrls) {
    if (queue.some((item) => item.id === id)) continue;
    URL.revokeObjectURL(entry.url);
    objectUrls.delete(id);
  }
  set({ queue });
}

/** 把一组音频并成一份队列：保持传入的顺序、按 id 去重，并确保 track 在其中。 */
function mergeQueue(list: Playable[], track: Playable): Playable[] {
  const seen = new Set<string>();
  const merged: Playable[] = [];
  for (const item of list) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    merged.push(item);
  }
  if (!seen.has(track.id)) merged.unshift(track);
  return merged;
}

/**
 * 播放一段音频。传入 queue 时，“上一轨 / 下一轨”就在这份列表里移动（例如创作台的 Takes、音频库里当前筛出的那批）；
 * 不传就是单独播放这一段（例如试听一个音色），它不进任何列表，上一轨 / 下一轨不可用。
 *
 * 不传 queue 的播放会替换掉原来的列表：列表是看不见的，如果让它混进各种来源的音频，
 * “下一轨”会放回刚才听过的那一轨，或者跳到很久以前的某次试听，没人说得清下一轨是什么。
 * 想回到某个列表，在那个列表里点一下任意一条就行。
 */
export function playTrack(track: Playable, queue?: Playable[]): void {
  const el = ensureAudio();
  const merged = queue ? mergeQueue(queue, track) : [track];
  // 队列里同一条换成这次拿到的版本：可能是刚按需取到音频的条目，也可能是重新合成的试听
  const list = merged.map((item) => (item.id === track.id ? track : item));
  setQueue(list, track);
  session += 1;
  tick({ timeMs: 0, durationMs: track.durationMs ?? 0 });

  if (track.blob?.type === RAW_STREAM_MIME) {
    // 仍然把它设为当前曲目，这样在播放器里能直接下载
    el.pause();
    el.removeAttribute('src');
    // 把元素彻底复位，否则再按播放会接着放上一条
    el.load();
    set({
      currentId: track.id,
      playing: false,
      status: 'error',
      error: 'PCM 是不带容器的裸采样数据，浏览器无法直接试听，可以下载后使用。',
    });
    return;
  }

  const source = sourceOf(track);
  if (!source) {
    set({ currentId: track.id, playing: false, status: 'error', error: '这段音频没有可以播放的数据。' });
    return;
  }

  set({ currentId: track.id, playing: true, status: 'loading', error: null });
  el.src = source;
  el.playbackRate = state.rate;
  el.volume = state.volume;
  const currentSession = session;
  el.play().catch((reason: unknown) => {
    if (currentSession !== session) return;
    reportPlayFailure(reason);
  });
}

export function togglePlay(): void {
  const el = audio;
  if (!el || !state.currentId) return;
  if (state.playing) {
    el.pause();
    return;
  }
  // 当前曲目没有可以播的地址（例如只能下载的 PCM）：原因已经写在状态里，不用再触发一次失败
  if (!el.getAttribute('src')) return;
  if (el.ended) el.currentTime = 0;
  // 上一次加载失败（例如网络不通）：重新加载一次再播
  if (el.error) {
    el.load();
    set({ status: 'loading', error: null });
  }
  // 连点两下时，前一次 play() 的落空不算错
  session += 1;
  const currentSession = session;
  el.play().catch((reason: unknown) => {
    if (currentSession === session) reportPlayFailure(reason);
  });
}

export function pause(): void {
  audio?.pause();
}

/** 按比例（0–1）跳转，只在音频已经载入时长后有效。 */
export function seekTo(ratio: number): void {
  const el = audio;
  if (!el || !Number.isFinite(el.duration) || el.duration <= 0) return;
  el.currentTime = clamp(ratio, 0, 1) * el.duration;
  tick({ timeMs: el.currentTime * 1000, durationMs: el.duration * 1000 });
}

export function skip(direction: -1 | 1): void {
  const { queue, currentId } = state;
  if (queue.length < 2) return;
  const index = queue.findIndex((item) => item.id === currentId);
  const target = queue[(index + direction + queue.length) % queue.length];
  if (!target || target.id === currentId) return;
  if (target.blob || target.url) {
    playTrack(target, queue);
    return;
  }
  if (!target.load) return;
  const missing = () => set({ status: 'error', error: '这段音频已经找不到了，它可能已被删除。' });
  void target
    .load()
    .then((loaded) => {
      if (loaded) playTrack(loaded, state.queue);
      else missing();
    })
    .catch(missing);
}

export function setRate(rate: number): void {
  const next = clamp(rate, 0.25, 4);
  set({ rate: next });
  if (audio) audio.playbackRate = next;
}

export function setVolume(volume: number): void {
  const next = clamp(volume, 0, 1);
  set({ volume: next });
  if (audio) audio.volume = next;
}
