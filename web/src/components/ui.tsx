import {
  useId,
  type ButtonHTMLAttributes,
  type HTMLAttributes,
  type InputHTMLAttributes,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type RefAttributes,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { ChevronDown, CircleAlert, CircleCheck, Info, LoaderCircle, TriangleAlert } from 'lucide-react';
import { cn } from '../lib/cn';
import { useTheme } from '../lib/hooks';
import { RangeSlider } from './liquid-glass/controls/RangeSlider';
import { Switch } from './liquid-glass/controls/Switch';
import { GlassButton, type GlassButtonSize } from './liquid-glass/glass-button';
import { GlassCard } from './liquid-glass/glass-card';
import type { GlassOptics } from './liquid-glass/glass-layer';
import { GlassLens } from './liquid-glass/glass-lens';
import { GlassSelect, type GlassSelectOption } from './liquid-glass/glass-select';

// ------------------------------------------------------------------ 玻璃材质预设（仅通过官方 props 传入）

/** 面板/壳层玻璃光学参数：亮色为晶莹日光通透玻璃（主方向），暗色为有环境光透光层级的深灰蓝玻璃。 */
export const SHELL_GLASS_OPTICS: GlassOptics = {
  borderColor: '#ffffff',
  borderAlpha: 0.85,
  borderWidth: 1.05,
  outlineColor: '#1a1815',
  outlineAlpha: 0.1,
  outlineWidth: 0.5,
  dark: {
    tintColor: '#1b1f29',
    tint: 0.5,
    borderColor: '#ffffff',
    borderAlpha: 0.44,
    outlineColor: '#000000',
    outlineAlpha: 0.34,
  },
};

/** 浮层/操作栏玻璃光学参数：更高透光度与明亮高光边，突出前后景深与底部声波曲线的真实折射。 */
export const FLOAT_GLASS_OPTICS: GlassOptics = {
  borderColor: '#ffffff',
  borderAlpha: 0.92,
  borderWidth: 1.15,
  outlineColor: '#1a1815',
  outlineAlpha: 0.11,
  outlineWidth: 0.5,
  dark: {
    tintColor: '#202532',
    tint: 0.42,
    borderColor: '#ffffff',
    borderAlpha: 0.52,
    outlineColor: '#000000',
    outlineAlpha: 0.36,
  },
};

// ------------------------------------------------------------------ 按钮

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  icon?: ReactNode;
}

const GHOST_SIZES: Record<ButtonSize, string> = {
  sm: 'h-8 gap-1.5 px-3 text-xs',
  md: 'h-10 gap-2 px-4 text-sm',
  lg: 'h-12 gap-2 px-5 text-[15px]',
};

const GLASS_SIZES: Record<ButtonSize, GlassButtonSize> = {
  sm: 'sm',
  md: 'md',
  lg: 'lg',
};

export function Button({
  variant = 'secondary',
  size = 'md',
  loading = false,
  icon,
  className,
  children,
  disabled,
  type = 'button',
  onClick,
  ...rest
}: ButtonProps) {
  const isDisabled = Boolean(disabled || loading);
  const leading = loading ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : icon;

  if (variant === 'ghost') {
    return (
      <button
        type={type}
        disabled={isDisabled}
        onClick={onClick}
        className={cn(
          'inline-flex shrink-0 items-center justify-center rounded-full font-medium whitespace-nowrap text-muted transition-colors',
          'hover:bg-surface-2 hover:text-ink active:scale-[0.98] motion-reduce:active:scale-100',
          'focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-45',
          GHOST_SIZES[size],
          className,
        )}
        {...rest}
      >
        {leading}
        {children}
      </button>
    );
  }

  const material = variant === 'secondary' ? 'clear' : 'tinted';
  const toneClass =
    variant === 'primary'
      ? 'bg-cta text-on-cta'
      : variant === 'danger'
        ? 'bg-[#9d3828] text-[#fbf8f4] dark:bg-[#bf503d] dark:text-[#fff9f7]'
        : '';

  return (
    <GlassButton
      type={type}
      material={material}
      size={GLASS_SIZES[size]}
      icon={leading}
      iconPosition="start"
      disabled={isDisabled}
      onClick={onClick ? (event) => onClick(event as unknown as ReactMouseEvent<HTMLButtonElement>) : undefined}
      className={cn(toneClass, className)}
      {...rest}
    >
      {children}
    </GlassButton>
  );
}

export function IconButton({
  label,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cn(
        'inline-flex size-8 shrink-0 items-center justify-center rounded-full text-muted transition-[background-color,color,transform]',
        'hover:bg-surface-2 hover:text-ink active:scale-95 motion-reduce:active:scale-100',
        'focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none disabled:opacity-40',
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

// ------------------------------------------------------------------ 表单

export const inputClass = cn(
  'w-full rounded-xl border border-line bg-surface-2 px-3.5 py-2.5 text-sm text-ink transition-colors',
  'placeholder:text-faint focus:border-line-strong focus:bg-surface focus:ring-2 focus:ring-accent/20 focus:outline-none disabled:opacity-50',
);

export function Field({
  label,
  hint,
  footer,
  children,
  className,
}: {
  label?: ReactNode;
  hint?: ReactNode;
  /** 放在标签同一行右侧的内容，通常是字数统计。 */
  footer?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('space-y-1.5', className)}>
      {(label || footer) && (
        <div className="flex items-baseline justify-between gap-3">
          {label && <span className="text-sm font-medium text-ink">{label}</span>}
          {footer && <span className="type-meta text-xs text-faint">{footer}</span>}
        </div>
      )}
      {children}
      {hint && <p className="text-xs leading-relaxed text-faint">{hint}</p>}
    </div>
  );
}

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement> & RefAttributes<HTMLInputElement>) {
  return <input className={cn(inputClass, className)} {...props} />;
}

// React 19 起 ref 是普通 prop，这里通过 rest 透传给原生元素
export function Textarea({
  className,
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement> & RefAttributes<HTMLTextAreaElement>) {
  return <textarea className={cn(inputClass, 'min-h-24 resize-y leading-relaxed', className)} {...props} />;
}

export function Select({ className, children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div className="relative">
      <select className={cn(inputClass, 'appearance-none pr-9', className)} {...props}>
        {children}
      </select>
      <ChevronDown
        className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-faint"
        aria-hidden
      />
    </div>
  );
}

/** 液态玻璃下拉选择器：使用官方 GlassSelect，展开时从按钮拉伸出液态玻璃列表。 */
export function GlassOptionSelect({
  label,
  value,
  onChange,
  options,
  placeholder,
  disabled,
  className,
}: {
  label: ReactNode;
  value: string;
  onChange: (value: string) => void;
  options: GlassSelectOption[];
  placeholder?: string;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <GlassSelect
      label={label}
      value={value}
      onValueChange={(next) => {
        if (next !== null) onChange(next);
      }}
      options={options}
      placeholder={placeholder}
      disabled={disabled}
      tempo="quick"
      className={cn('w-full gap-1.5 [&_label]:text-xs [&_label]:font-medium [&_label]:text-muted', className)}
    />
  );
}

export function Slider({
  label,
  value,
  min,
  max,
  step = 0.05,
  onChange,
  format,
}: {
  label: ReactNode;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (value: number) => void;
  format?: (value: number) => string;
}) {
  const theme = useTheme();
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-sm">
        <span className="type-eyebrow text-muted">{label}</span>
        <span className="type-meta text-xs font-medium text-ink">{format ? format(value) : value}</span>
      </div>
      <div className="px-0.5 py-0.5">
        <RangeSlider
          value={value}
          onChange={onChange}
          min={min}
          max={max}
          step={step}
          size="sm"
          label=""
          showValue={false}
          theme={theme}
          color={theme === 'dark' ? '#e6e2d8' : '#1f1b16'}
        />
      </div>
    </div>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
  description,
  disabled,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: ReactNode;
  description?: ReactNode;
  disabled?: boolean;
}) {
  const theme = useTheme();
  const labelId = useId();

  return (
    <div
      onClick={() => {
        if (!disabled) onChange(!checked);
      }}
      className={cn(
        'flex w-full cursor-pointer items-center justify-between gap-4 rounded-2xl border border-line bg-surface-2 px-3.5 py-3 text-left transition-colors',
        'hover:bg-surface-3',
        disabled && 'cursor-not-allowed opacity-50',
      )}
    >
      <span id={labelId} className="min-w-0 select-none">
        <span className="block text-sm font-medium text-ink">{label}</span>
        {description && <span className="block text-xs leading-relaxed text-faint">{description}</span>}
      </span>
      <span
        className="shrink-0"
        onClick={(event) => event.stopPropagation()}
        aria-labelledby={labelId}
      >
        <Switch
          checked={checked}
          onChange={onChange}
          disabled={disabled}
          label=""
          size="md"
          theme={theme}
          color={theme === 'dark' ? '#e6e2d8' : '#1f1b16'}
        />
      </span>
    </div>
  );
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  fill,
  compact = false,
  className,
}: {
  options: Array<{ value: T; label: ReactNode; disabled?: boolean; title?: string }>;
  value: T;
  onChange: (value: T) => void;
  /** 撑满容器宽度，各选项均分。 */
  fill?: boolean;
  /** 紧凑尺寸，用于移动端窄空间（例如音色选择器筛选栏）。 */
  compact?: boolean;
  className?: string;
}) {
  return (
    <div
      role="tablist"
      data-glass-host=""
      className={cn(
        'relative isolate items-center gap-1 rounded-full bg-surface-2 p-1 ring-1 ring-inset ring-line',
        fill ? 'flex w-full' : 'inline-flex',
        className,
      )}
    >
      <GlassLens value={value} />
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={selected}
            disabled={option.disabled}
            title={option.title}
            onClick={() => onChange(option.value)}
            className={cn(
              'relative inline-flex items-center justify-center rounded-full font-medium whitespace-nowrap transition-colors duration-200 select-none',
              compact ? 'h-7 px-1.5 text-[11px] sm:h-8 sm:px-3 sm:text-sm' : 'h-8 px-3.5 text-sm',
              '[[data-glass-moving]_&]:transition-none focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40',
              fill && 'min-w-0 flex-1',
              selected
                ? 'text-ink [[data-glass-traveling]_&]:text-muted'
                : 'text-muted hover:text-ink',
            )}
          >
            {selected && (
              <span
                aria-hidden
                data-glass-highlight=""
                className="absolute inset-0 rounded-full bg-white shadow-sm dark:bg-[#2a2c32] [[data-glass-moving]_&]:opacity-0"
              />
            )}
            <span className="relative z-20 inline-flex items-center gap-1.5 truncate">{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}

// ------------------------------------------------------------------ 容器与标识

export function Card({
  glass = false,
  className,
  children,
  ...rest
}: HTMLAttributes<HTMLDivElement> & {
  /** 是否使用 WebGL2 真实折射玻璃卡片外壳（用于重要面板与浮层，列表项默认使用轻量化半透明面以保持流畅）。 */
  glass?: boolean;
}) {
  if (glass) {
    return (
      <GlassCard
        tint={0.62}
        blur={7}
        optics={SHELL_GLASS_OPTICS}
        className={cn('rounded-2xl text-ink', className)}
        {...rest}
      >
        {children}
      </GlassCard>
    );
  }
  return (
    <div
      className={cn(
        'rounded-2xl border border-line bg-surface shadow-sm ring-1 ring-inset ring-white/45 dark:ring-white/[0.07]',
        className,
      )}
      {...rest}
    >
      {children}
    </div>
  );
}

export function SectionLabel({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <p className={cn('type-eyebrow font-semibold text-faint', className)}>{children}</p>
  );
}

type BadgeTone = 'neutral' | 'mimo' | 'fish' | 'success' | 'warning' | 'danger' | 'accent';

/** 两种引擎标签的取色。界面不带彩色，靠形状分：Fish 实心，MiMo 描边。 */
export const PROVIDER_BADGE_CLASS: Record<'mimo' | 'fish', string> = {
  mimo: 'border-mimo bg-mimo-soft text-mimo',
  fish: 'bg-fish-soft text-on-fish',
};

const BADGE_TONES: Record<BadgeTone, string> = {
  neutral: 'bg-surface-2 text-muted',
  ...PROVIDER_BADGE_CLASS,
  success: 'bg-success-soft text-success',
  warning: 'bg-warning-soft text-warning',
  danger: 'bg-danger-soft text-danger',
  accent: 'bg-accent-soft text-accent',
};

export function Badge({
  tone = 'neutral',
  className,
  children,
}: {
  tone?: BadgeTone;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap',
        BADGE_TONES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
  className,
}: {
  tabs: Array<{ id: T; label: ReactNode; count?: number }>;
  value: T;
  onChange: (id: T) => void;
  className?: string;
}) {
  return (
    <div className={cn('overflow-x-auto pb-1', className)}>
      <div
        role="tablist"
        data-glass-host=""
        className="relative isolate inline-flex items-center gap-1 rounded-full bg-surface-2 p-1 ring-1 ring-inset ring-line"
      >
        <GlassLens value={value} />
        {tabs.map((tab) => {
          const selected = tab.id === value;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => onChange(tab.id)}
              className={cn(
                'relative inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-sm font-medium whitespace-nowrap transition-colors duration-200 select-none',
                '[[data-glass-moving]_&]:transition-none focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none',
                selected
                  ? 'text-ink [[data-glass-traveling]_&]:text-muted'
                  : 'text-muted hover:text-ink',
              )}
            >
              {selected && (
                <span
                  aria-hidden
                  data-glass-highlight=""
                  className="absolute inset-0 rounded-full bg-white shadow-sm dark:bg-[#2a2c32] [[data-glass-moving]_&]:opacity-0"
                />
              )}
              <span className="relative z-20 inline-flex items-center gap-1.5">
                {tab.label}
                {tab.count !== undefined && (
                  <span className="rounded-full bg-surface-3 px-1.5 py-0.5 text-[11px] leading-none tabular-nums text-faint">
                    {tab.count}
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ 提示

type AlertTone = 'info' | 'warning' | 'danger' | 'success';

const ALERT_ICONS = {
  info: Info,
  warning: TriangleAlert,
  danger: CircleAlert,
  success: CircleCheck,
} as const;

const ALERT_BOX: Record<AlertTone, { box: string; icon: string }> = {
  info: { box: 'border-accent/25 bg-accent-soft', icon: 'text-accent' },
  warning: { box: 'border-warning/30 bg-warning-soft', icon: 'text-warning' },
  danger: { box: 'border-danger/30 bg-danger-soft', icon: 'text-danger' },
  success: { box: 'border-success/30 bg-success-soft', icon: 'text-success' },
};

export function Alert({
  tone = 'info',
  title,
  children,
  action,
  className,
}: {
  tone?: AlertTone;
  title?: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  const Icon = ALERT_ICONS[tone];
  return (
    <div
      className={cn('flex gap-2.5 rounded-2xl border px-3.5 py-3', ALERT_BOX[tone].box, className)}
      role={tone === 'danger' ? 'alert' : 'status'}
    >
      <Icon className={cn('mt-0.5 size-4 shrink-0', ALERT_BOX[tone].icon)} aria-hidden />
      <div className="min-w-0 flex-1 space-y-1">
        {title && <p className="text-sm font-medium text-ink">{title}</p>}
        {children && <div className="text-sm leading-relaxed break-words text-ink">{children}</div>}
        {action && <div className="pt-1">{action}</div>}
      </div>
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-line bg-surface/40 px-6 py-12 text-center',
        className,
      )}
    >
      {icon && (
        <div className="flex size-11 items-center justify-center rounded-full border border-line bg-surface-2 text-faint">
          {icon}
        </div>
      )}
      <div className="space-y-1">
        <p className="text-sm font-medium text-ink">{title}</p>
        {description && <p className="max-w-sm text-xs leading-relaxed text-faint">{description}</p>}
      </div>
      {action && <div className="mt-1">{action}</div>}
    </div>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <LoaderCircle className={cn('size-4 animate-spin text-faint', className)} aria-hidden />;
}
