type StopPlayback = () => void;

let current: StopPlayback | null = null;

/** 页面上同时只允许一段音频在播放：新的开始前先停掉旧的。 */
export function claimPlayback(stop: StopPlayback): void {
  current?.();
  current = stop;
}

export function releasePlayback(stop: StopPlayback): void {
  if (current === stop) current = null;
}
