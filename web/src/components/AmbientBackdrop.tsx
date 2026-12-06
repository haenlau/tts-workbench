import { useTheme } from '../lib/hooks';

/**
 * 安静的声学环境光与声波几何底景。
 * 刻意使用真实 DOM 元素（径向渐变 + 内联 SVG，而非 ::before/::after 或 CSS blur 滤镜），
 * 这样 Liquid Glass 的 WebGL2 DOM 快照能够真实采集并折射这些微弱的光影与声波线条，
 * 让深色和浅色玻璃面板都有克制、可辨的边缘折射与前后景深，同时保持低对比度、不抢文字焦点。
 */
export function AmbientBackdrop() {
  const theme = useTheme();
  const dark = theme === 'dark';

  return (
    <div
      aria-hidden
      className="pointer-events-none fixed inset-0 -z-10 overflow-hidden select-none"
      style={{
        background: dark
          ? 'linear-gradient(155deg, #07080a 0%, #0d0e11 48%, #08090b 100%)'
          : 'linear-gradient(155deg, #ebe7df 0%, #f4f1ea 48%, #e6e1d7 100%)',
      }}
    >
      {/* 左上侧环境柔光：衬托导航玻璃边缘与高光 */}
      <div
        className="absolute -top-32 -left-24 h-[520px] w-[520px] rounded-full"
        style={{
          background: dark
            ? 'radial-gradient(circle, rgba(232, 236, 244, 0.085) 0%, rgba(212, 218, 228, 0.032) 42%, rgba(0, 0, 0, 0) 72%)'
            : 'radial-gradient(circle, rgba(255, 255, 255, 0.78) 0%, rgba(255, 255, 255, 0.25) 45%, rgba(255, 255, 255, 0) 74%)',
        }}
      />

      {/* 右下侧声场漫反射：衬托右侧配置面板与底部播放器玻璃 */}
      <div
        className="absolute -right-28 -bottom-36 h-[640px] w-[640px] rounded-full"
        style={{
          background: dark
            ? 'radial-gradient(circle, rgba(236, 232, 222, 0.075) 0%, rgba(196, 200, 210, 0.028) 46%, rgba(0, 0, 0, 0) 74%)'
            : 'radial-gradient(circle, rgba(31, 27, 22, 0.065) 0%, rgba(31, 27, 22, 0.022) 46%, rgba(31, 27, 22, 0) 74%)',
        }}
      />

      {/* 中央偏上克制的光晕：让操作栏、弹窗与浮层在玻璃边缘有柔和的亮度梯度 */}
      <div
        className="absolute top-[14%] left-[34%] h-[460px] w-[560px] rounded-full"
        style={{
          background: dark
            ? 'radial-gradient(ellipse at center, rgba(226, 230, 238, 0.048) 0%, rgba(205, 210, 220, 0.016) 50%, rgba(0, 0, 0, 0) 76%)'
            : 'radial-gradient(ellipse at center, rgba(255, 255, 255, 0.65) 0%, rgba(255, 255, 255, 0.16) 52%, rgba(255, 255, 255, 0) 76%)',
        }}
      />

      {/* 克制的单色声波曲线与声学同心弧：给 WebGL2 折射提供清晰的低对比几何纹理 */}
      <svg
        viewBox="0 0 1600 960"
        preserveAspectRatio="xMidYMid slice"
        className="h-full w-full"
        fill="none"
      >
        <defs>
          <linearGradient id="air1-wave-a" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor={dark ? '#e8ebf0' : '#1f1b16'} stopOpacity="0.02" />
            <stop offset="22%" stopColor={dark ? '#e8ebf0' : '#1f1b16'} stopOpacity={dark ? '0.13' : '0.1'} />
            <stop offset="56%" stopColor={dark ? '#f2efe6' : '#1f1b16'} stopOpacity={dark ? '0.07' : '0.06'} />
            <stop offset="85%" stopColor={dark ? '#e8ebf0' : '#1f1b16'} stopOpacity={dark ? '0.14' : '0.1'} />
            <stop offset="100%" stopColor={dark ? '#e8ebf0' : '#1f1b16'} stopOpacity="0.02" />
          </linearGradient>
          <linearGradient id="air1-wave-b" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={dark ? '#f4f2ec' : '#1f1b16'} stopOpacity={dark ? '0.09' : '0.075'} />
            <stop offset="50%" stopColor={dark ? '#d8dde6' : '#1f1b16'} stopOpacity={dark ? '0.04' : '0.035'} />
            <stop offset="100%" stopColor={dark ? '#f4f2ec' : '#1f1b16'} stopOpacity={dark ? '0.11' : '0.08'} />
          </linearGradient>
        </defs>

        {/* 横贯画面的低频声波谐波（穿过侧边栏、操作栏与右侧面板下方，形成真实折射感） */}
        <path
          d="M-60 660 C 180 580, 340 730, 580 650 C 820 570, 990 720, 1260 632 C 1420 580, 1520 620, 1660 600"
          stroke="url(#air1-wave-a)"
          strokeWidth="1.25"
        />
        <path
          d="M-60 692 C 200 622, 360 752, 600 676 C 850 598, 1020 742, 1290 664 C 1445 618, 1540 654, 1660 638"
          stroke="url(#air1-wave-a)"
          strokeWidth="1"
          strokeOpacity="0.72"
        />
        <path
          d="M-60 726 C 215 674, 385 776, 635 710 C 885 642, 1060 768, 1320 704 C 1465 668, 1550 692, 1660 680"
          stroke="url(#air1-wave-a)"
          strokeWidth="0.85"
          strokeOpacity="0.48"
        />

        {/* 上部极淡的声波轮廓，衬托导航顶部与主标题区域 */}
        <path
          d="M-40 168 C 220 112, 410 226, 690 154 C 950 86, 1180 212, 1640 132"
          stroke="url(#air1-wave-b)"
          strokeWidth="1"
          strokeOpacity="0.75"
        />
        <path
          d="M-40 194 C 240 144, 435 244, 710 182 C 970 124, 1200 232, 1640 164"
          stroke="url(#air1-wave-b)"
          strokeWidth="0.8"
          strokeOpacity="0.45"
        />

        {/* 右侧与左下角的声学同心弧（隐喻振膜与声场扩散） */}
        <g stroke={dark ? '#ebedf2' : '#1f1b16'} strokeOpacity={dark ? '0.055' : '0.055'}>
          <circle cx="1390" cy="240" r="190" strokeWidth="1" />
          <circle cx="1390" cy="240" r="295" strokeWidth="0.85" strokeOpacity={dark ? '0.04' : '0.04'} />
          <circle cx="1390" cy="240" r="410" strokeWidth="0.75" strokeOpacity={dark ? '0.028' : '0.028'} />

          <circle cx="120" cy="790" r="165" strokeWidth="1" />
          <circle cx="120" cy="790" r="265" strokeWidth="0.8" strokeOpacity={dark ? '0.038' : '0.038'} />
        </g>

        {/* 底部轻微的声学刻度条，给底部全局播放器和操作栏玻璃提供折射细节 */}
        <g stroke={dark ? '#eef0f5' : '#1f1b16'} strokeOpacity={dark ? '0.07' : '0.065'} strokeLinecap="round">
          {Array.from({ length: 48 }, (_, index) => {
            const x = 64 + index * 31.5;
            const amp = 6 + Math.round(Math.abs(Math.sin(index * 0.42) * Math.cos(index * 0.17 + 0.6)) * 26);
            return <line key={index} x1={x} y1={912 - amp} x2={x} y2={912 + amp} strokeWidth="1.2" />;
          })}
        </g>
      </svg>
    </div>
  );
}
