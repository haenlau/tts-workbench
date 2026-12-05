import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Button } from './ui';

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

/** 兜住渲染过程中的异常，避免整个页面白屏。 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('页面渲染出错', error, info.componentStack);
  }

  render(): ReactNode {
    if (!this.state.error) return this.props.children;
    return (
      <div className="flex min-h-full items-center justify-center p-6">
        <div className="w-full max-w-md rounded-2xl border border-line bg-surface p-6 shadow-xl">
          <h1 className="text-base font-semibold text-ink">页面出了点问题</h1>
          <p className="mt-2 text-sm leading-relaxed break-words text-muted">{this.state.error.message}</p>
          <pre className="mt-3 max-h-48 overflow-auto rounded-lg bg-surface-2 p-3 text-xs whitespace-pre-wrap break-all text-faint">
            {this.state.error.stack}
          </pre>
          <div className="mt-4 flex gap-2">
            <Button variant="primary" onClick={() => window.location.reload()}>
              刷新页面
            </Button>
            <Button onClick={() => this.setState({ error: null })}>重试</Button>
          </div>
        </div>
      </div>
    );
  }
}
