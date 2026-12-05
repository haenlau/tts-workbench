import { cn } from '../lib/cn';

/**
 * 每个音色一颗由名字决定的渐变“声纹球”：同名的音色在任何地方都是同一副样子。
 * 配色取自一组固定色板，高光位置随名字变化。
 */
const PALETTES: Array<[string, string, string]> = [
  ['#fde68a', '#f97316', '#be185d'],
  ['#bae6fd', '#3b82f6', '#312e81'],
  ['#fbcfe8', '#ec4899', '#7e22ce'],
  ['#a7f3d0', '#10b981', '#065f46'],
  ['#e0e7ff', '#6366f1', '#1e1b4b'],
  ['#fed7aa', '#ea580c', '#431407'],
  ['#f5d0fe', '#a855f7', '#581c87'],
  ['#cffafe', '#06b6d4', '#164e63'],
  ['#fecaca', '#ef4444', '#7f1d1d'],
  ['#e9d5ff', '#d946ef', '#701a75'],
  ['#fef3c7', '#eab308', '#713f12'],
  ['#ccfbf1', '#14b8a6', '#134e4a'],
];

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
  /** 在球体外侧加一圈同色的柔光，用在“当前音色”这类需要突出的位置。 */
  glow?: boolean;
  className?: string;
}) {
  const digest = hash(seed);
  const [light, mid, dark] = PALETTES[digest % PALETTES.length];
  const highlight = 24 + (Math.floor(digest / 8) % 5) * 6;

  return (
    <span
      aria-hidden
      className={cn('relative shrink-0 overflow-hidden rounded-full', className)}
      style={{
        width: size,
        height: size,
        background: `radial-gradient(circle at ${highlight}% ${highlight}%, ${light}, ${mid} 55%, ${dark})`,
        boxShadow: glow
          ? `0 0 ${Math.round(size * 0.7)}px ${mid}66, inset 0 0 0 1px rgba(255, 255, 255, 0.1)`
          : 'inset 0 0 0 1px rgba(255, 255, 255, 0.1)',
      }}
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
