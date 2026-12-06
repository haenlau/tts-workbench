import { useState, type FormEvent } from 'react';
import { Eye, EyeOff, KeyRound } from 'lucide-react';
import { updateSettings, useSettings } from '../storage/settings';
import { GlassCard } from './liquid-glass/glass-card';
import { Button, FLOAT_GLASS_OPTICS, Input, Spinner } from './ui';

/** 访问码录入页。verifying = 正在校验；invalid = 缺少访问码或访问码错误；message = 校验本身出错的原因。 */
export function AccessScreen({
  verifying,
  invalid,
  message,
}: {
  verifying: boolean;
  invalid: boolean;
  message: string | null;
}) {
  const saved = useSettings().accessCode;
  const [code, setCode] = useState(saved);
  const [visible, setVisible] = useState(false);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    updateSettings({ accessCode: code.trim() });
  };

  return (
    <div className="flex min-h-full items-center justify-center p-6">
      <GlassCard
        tint={0.56}
        blur={7}
        optics={FLOAT_GLASS_OPTICS}
        className="w-full max-w-sm animate-dialog-in rounded-[30px] p-7 text-ink"
      >
        <form onSubmit={submit}>
          <div className="mx-auto flex size-12 items-center justify-center rounded-2xl border border-line bg-surface-2 text-accent">
            <KeyRound className="size-6" aria-hidden />
          </div>
          <h1 className="type-page-title mt-4 text-center text-xl text-ink">Air1 · 需要访问码</h1>
          <p className="mt-1.5 text-center text-sm leading-relaxed text-muted">
            这个声音工作台使用站主内置的引擎密钥，请输入访问码后继续。
          </p>

          <div className="relative mt-5">
            <Input
              type={visible ? 'text' : 'password'}
              value={code}
              onChange={(event) => setCode(event.target.value)}
              placeholder="请输入访问码"
              autoComplete="off"
              spellCheck={false}
              autoFocus
              className="pr-10"
            />
            <button
              type="button"
              aria-label={visible ? '隐藏访问码' : '显示访问码'}
              onClick={() => setVisible((value) => !value)}
              className="absolute top-1/2 right-2 -translate-y-1/2 rounded-full p-1 text-faint hover:text-ink"
            >
              {visible ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
            </button>
          </div>

          <div className="mt-3 min-h-5 text-center text-sm" aria-live="polite">
            {verifying ? (
              <span className="inline-flex items-center gap-1.5 text-muted">
                <Spinner />
                正在验证…
              </span>
            ) : invalid ? (
              <span className="text-danger">{message ?? '访问码不正确，请重新输入。'}</span>
            ) : null}
          </div>

          <Button
            type="submit"
            variant="primary"
            size="lg"
            className="mt-4 w-full"
            disabled={!code.trim() || verifying}
            icon={<KeyRound className="size-4" aria-hidden />}
          >
            验证并进入
          </Button>
          <p className="mt-4 text-center text-xs leading-relaxed text-faint">
            访问码只保存在当前浏览器里，不会上传到任何第三方。
          </p>
        </form>
      </GlassCard>
    </div>
  );
}
