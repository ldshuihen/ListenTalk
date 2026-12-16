import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  State
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || '界面渲染发生意外异常',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('[ListenTalk ErrorBoundary]', error, info.componentStack);
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <div className="w-full max-w-md rounded-2xl border border-rose-200 bg-white p-6 text-center shadow-lg space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-600">
            <AlertTriangle className="h-6 w-6" />
          </div>
          <h2 className="text-lg font-bold text-slate-900">页面遇到了一点小问题</h2>
          <p className="text-xs leading-relaxed text-slate-500">
            你的本地学习进度与词库已安全保存在 SQLite 中，不会丢失。点击下方按钮即可快速恢复界面。
          </p>
          <div className="rounded-xl bg-slate-50 p-3 text-left font-mono text-[11px] text-rose-700 break-all">
            {this.state.message}
          </div>
          <button
            onClick={() => window.location.reload()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            <RotateCcw className="h-4 w-4" />
            重新加载应用
          </button>
        </div>
      </div>
    );
  }
}
