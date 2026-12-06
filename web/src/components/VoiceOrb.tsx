import type { CSSProperties } from 'react';
import { cn } from '../lib/cn';

/**
 * 每个音色一颗由名字决定的“墨球”：同名的音色在任何地方都是同一副样子。
 * 界面不带颜色，所以不用色相区分，改用浓淡——从五档墨色里取三档（styles.css 的 --wash-0 最淡 … --wash-4 最浓）
 * 做径向渐变，哪三档、高光偏在哪儿都随名字变化。墨水主题里五档墨色整个反过来，球在墨黑底上仍然看得见。
 */
const INKS: Array<[number, number, number]> = [
  [1, 4, 4],
  [2, 4, 4],
  [0, 3, 4],
  [2, 3, 4],
  [1, 3, 4],
  [0, 2, 4],
  [1, 3, 3],
  [0, 2, 3],
  [2, 3, 3],
  [0, 1, 3],
  [1, 2, 3],
  [0, 1, 2],
];

type OrbStyle = CSSProperties & {
  '--orb-light': string;
  '--orb-mid': string;
  '--orb-dark': string;
  '--orb-edge': string;
};

function hash(seed: string): number {
  let value = 2166136261;
  for (let index = 0; index < seed.length; index += 1) {
    value ^= seed.charCodeAt(index);
    value = Math.imul(value, 16777619);
  }
  return value >>> 0;
}

export function VoiceOrb({
  seed,
  size = 40,
  glow = false,
  className,
}: {
  /** 通常传“类型:ID”，保证同名但不同来源的音色也能区分开。 */
  seed: string;
  size?: number;
  /** 在球体外侧晕开一圈淡淡的墨，用在“当前音色”这类需要突出的位置。 */
  glow?: boolean;
  className?: string;
}) {
  const digest = hash(seed);
  const [light, mid, dark] = INKS[digest % INKS.length];
  const highlight = 24 + (Math.floor(digest / 8) % 5) * 6;

  return (
    <span
      aria-hidden
      className={cn('relative shrink-0 overflow-hidden rounded-full', className)}
      style={
        {
          width: size,
          height: size,
          '--orb-light': `var(--wash-${light})`,
          '--orb-mid': `var(--wash-${mid})`,
          '--orb-dark': `var(--wash-${dark})`,
          // 边缘压一圈最浓的那档墨，淡墨球放在纸面上也有轮廓
          '--orb-edge': 'color-mix(in srgb, var(--orb-dark) 30%, transparent)',
          background: `radial-gradient(circle at ${highlight}% ${highlight}%, var(--orb-light), var(--orb-mid) 55%, var(--orb-dark))`,
          boxShadow: glow
            ? `0 0 ${Math.round(size * 0.7)}px color-mix(in srgb, var(--orb-mid) 55%, transparent), inset 0 0 0 1px var(--orb-edge)`
            : 'inset 0 0 0 1px var(--orb-edge)',
        } as OrbStyle
      }
    >
      {/* 细密的网点叠在渐变上，做出声纹的质感 */}
      <span
        className="absolute inset-0 rounded-full opacity-45 mix-blend-overlay"
        style={{
          backgroundImage: 'radial-gradient(rgba(255, 255, 255, 0.7) 0.6px, transparent 0.9px)',
          backgroundSize: '3px 3px',
        }}
      />
    </span>
  );
}
