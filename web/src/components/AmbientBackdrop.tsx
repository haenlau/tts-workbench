import { useTheme } from '../lib/hooks';

/**
 * 双主题声学环境光与几何底景：
 * - 亮色「晴光」（主方向）：清透日光画廊与柔和斜向采光带，配合细密石墨声波与白色折射高光，
 *   让清透液态玻璃在白昼环境下呈现晶莹边缘弯折与通透景深。
 * - 暗色「夜幕」：克制中性银灰/暖钨丝环境光漫反射与清晰声波弧线，
 *   保证暗色下同样具备充足的环境光亮度梯度与多层透光层次，不发黑、不闷死、不彩色化。
 * 全部采用真实 DOM 渐变与内联 SVG（不使用 ::before/::after 或 CSS blur），
 * 以确保 Liquid Glass WebGL2 DOM 快照能够真实采集并折射底景。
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
          ? 'linear-gradient(152deg, #0d0f13 0%, #151820 46%, #0c0e12 100%)'
          : 'linear-gradient(148deg, #efece6 0%, #f7f5f0 44%, #e5e1d8 100%)',
      }}
    >
      {/* 斜向建筑采光带：穿过侧边栏、写作区与右侧配置面板，为玻璃边缘提供连续亮度梯度 */}
      <div
        className="absolute inset-0"
        style={{
          background: dark
            ? 'linear-gradient(122deg, rgba(255, 255, 255, 0) 14%, rgba(232, 238, 248, 0.095) 46%, rgba(242, 238, 228, 0.04) 62%, rgba(255, 255, 255, 0) 82%)'
            : 'linear-gradient(118deg, rgba(255, 255, 255, 0) 12%, rgba(255, 255, 255, 0.72) 45%, rgba(255, 253, 248, 0.32) 64%, rgba(255, 255, 255, 0) 84%)',
        }}
      />

      {/* 左上主环境光：衬托侧边栏与品牌区玻璃 */}
      <div
        className="absolute -top-36 -left-28 h-[560px] w-[580px] rounded-full"
        style={{
          background: dark
            ? 'radial-gradient(circle, rgba(232, 238, 248, 0.17) 0%, rgba(206, 214, 228, 0.068) 42%, rgba(0, 0, 0, 0) 74%)'
            : 'radial-gradient(circle, rgba(255, 255, 255, 0.96) 0%, rgba(255, 253, 248, 0.48) 44%, rgba(255, 255, 255, 0) 75%)',
        }}
      />

      {/* 右上与右侧声场漫反射：衬托右侧配置面板与下拉浮层的透光层次 */}
      <div
        className="absolute -top-24 -right-32 h-[620px] w-[620px] rounded-full"
        style={{
          background: dark
            ? 'radial-gradient(circle, rgba(240, 236, 226, 0.145) 0%, rgba(212, 218, 230, 0.055) 44%, rgba(0, 0, 0, 0) 74%)'
            : 'radial-gradient(circle, rgba(36, 33, 28, 0.075) 0%, rgba(36, 33, 28, 0.024) 46%, rgba(36, 33, 28, 0) 74%)',
        }}
      />

      {/* 下部地面反光/石材阴影：让操作栏与底部播放器玻璃边缘形成清晰折射对比 */}
      <div
        className="absolute -bottom-40 left-[22%] h-[520px] w-[760px] rounded-full"
        style={{
          background: dark
            ? 'radial-gradient(ellipse at center, rgba(224, 231, 244, 0.125) 0%, rgba(196, 204, 220, 0.045) 48%, rgba(0, 0, 0, 0) 76%)'
            : 'radial-gradient(ellipse at center, rgba(34, 30, 24, 0.085) 0%, rgba(34, 30, 24, 0.028) 48%, rgba(34, 30, 24, 0) 76%)',
        }}
      />

      {/* 克制的单色声波曲线、同心声场弧与声学标尺：为 WebGL2 液态玻璃提供真实可弯折的光学细节 */}
      <svg
        viewBox="0 0 1600 960"
        preserveAspectRatio="xMidYMid slice"
        className="h-full w-full"
        fill="none"
      >
        <defs>
          <linearGradient id="air1-wave-a" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor={dark ? '#eef2f8' : '#1e1b16'} stopOpacity="0.03" />
            <stop offset="18%" stopColor={dark ? '#eef2f8' : '#1e1b16'} stopOpacity={dark ? '0.24' : '0.16'} />
            <stop offset="52%" stopColor={dark ? '#f5f1e6' : '#1e1b16'} stopOpacity={dark ? '0.14' : '0.095'} />
            <stop offset="84%" stopColor={dark ? '#eef2f8' : '#1e1b16'} stopOpacity={dark ? '0.26' : '0.17'} />
            <stop offset="100%" stopColor={dark ? '#eef2f8' : '#1e1b16'} stopOpacity="0.03" />
          </linearGradient>
          <linearGradient id="air1-wave-b" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={dark ? '#f5f2ea' : '#1e1b16'} stopOpacity={dark ? '0.18' : '0.12'} />
            <stop offset="50%" stopColor={dark ? '#dce2ee' : '#1e1b16'} stopOpacity={dark ? '0.085' : '0.06'} />
            <stop offset="100%" stopColor={dark ? '#f5f2ea' : '#1e1b16'} stopOpacity={dark ? '0.2' : '0.13'} />
          </linearGradient>
          <linearGradient id="air1-caustic" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0" />
            <stop offset="28%" stopColor="#ffffff" stopOpacity={dark ? '0.12' : '0.78'} />
            <stop offset="68%" stopColor="#ffffff" stopOpacity={dark ? '0.08' : '0.62'} />
            <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
          </linearGradient>
        </defs>

        {/* 横贯画面的声波谐波带（穿过侧边栏、悬浮操作栏与右侧面板后方） */}
        <path
          d="M-60 656 C 180 572, 340 732, 580 648 C 820 564, 990 722, 1260 628 C 1420 574, 1520 618, 1660 596"
          stroke="url(#air1-wave-a)"
          strokeWidth="1.45"
        />
        <path
          d="M-60 660 C 180 576, 340 736, 580 652 C 820 568, 990 726, 1260 632 C 1420 578, 1520 622, 1660 600"
          stroke="url(#air1-caustic)"
          strokeWidth="1.1"
        />
        <path
          d="M-60 692 C 200 618, 360 754, 600 674 C 850 594, 1020 744, 1290 662 C 1445 616, 1540 654, 1660 636"
          stroke="url(#air1-wave-a)"
          strokeWidth="1.1"
          strokeOpacity="0.76"
        />
        <path
          d="M-60 728 C 215 674, 385 778, 635 710 C 885 642, 1060 768, 1320 704 C 1465 668, 1550 692, 1660 680"
          stroke="url(#air1-wave-a)"
          strokeWidth="0.9"
          strokeOpacity="0.52"
        />

        {/* 上部柔和声波轮廓与高光带 */}
        <path
          d="M-40 164 C 220 106, 410 226, 690 150 C 950 82, 1180 212, 1640 128"
          stroke="url(#air1-wave-b)"
          strokeWidth="1.15"
        />
        <path
          d="M-40 168 C 220 110, 410 230, 690 154 C 950 86, 1180 216, 1640 132"
          stroke="url(#air1-caustic)"
          strokeWidth="1"
        />
        <path
          d="M-40 194 C 240 144, 435 244, 710 182 C 970 124, 1200 232, 1640 164"
          stroke="url(#air1-wave-b)"
          strokeWidth="0.85"
          strokeOpacity="0.58"
        />

        {/* 右上与左下角的声学同心弧 */}
        <g stroke={dark ? '#edf1f7' : '#1e1b16'} strokeOpacity={dark ? '0.12' : '0.095'}>
          <circle cx="1385" cy="236" r="185" strokeWidth="1.1" />
          <circle cx="1385" cy="236" r="290" strokeWidth="0.9" strokeOpacity={dark ? '0.08' : '0.068'} />
          <circle cx="1385" cy="236" r="405" strokeWidth="0.8" strokeOpacity={dark ? '0.055' : '0.048'} />

          <circle cx="118" cy="792" r="165" strokeWidth="1.1" />
          <circle cx="118" cy="792" r="268" strokeWidth="0.85" strokeOpacity={dark ? '0.075' : '0.062'} />
        </g>

        {/* 底部精细声学频率标尺，为底部播放器与操作栏玻璃边缘提供可折射几何 */}
        <g stroke={dark ? '#f0f3f8' : '#1e1b16'} strokeOpacity={dark ? '0.14' : '0.11'} strokeLinecap="round">
          {Array.from({ length: 52 }, (_, index) => {
            const x = 52 + index * 29.5;
            const amp = 7 + Math.round(Math.abs(Math.sin(index * 0.42) * Math.cos(index * 0.17 + 0.6)) * 28);
            return <line key={index} x1={x} y1={912 - amp} x2={x} y2={912 + amp} strokeWidth="1.25" />;
          })}
        </g>
      </svg>
    </div>
  );
}
