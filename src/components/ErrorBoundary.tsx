import { Component, type ErrorInfo, type ReactNode } from 'react';
import { RefreshCw, ShieldAlert } from 'lucide-react';
import { SITE_CONFIG } from '../config/siteConfig';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = {
    hasError: false,
    message: '',
  };

  static getDerivedStateFromError(error: Error): State {
    let display = error.message || 'An unexpected error occurred.';
    try {
      const parsed = JSON.parse(error.message) as {
        error?: string;
        operationType?: string;
        path?: string;
      };
      if (parsed.error) {
        display = `Permission or data error (${parsed.operationType || 'request'} on ${parsed.path || 'record'}): ${parsed.error}`;
      }
    } catch {
      // Plain error message
    }
    return {
      hasError: true,
      message: display,
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('App ErrorBoundary caught error:', error, info);
  }

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-dvh bg-[#F6F8FC] text-[#0B132B] flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-white border border-[#DDE4F0] rounded-2xl p-6 space-y-4">
          <div className="w-11 h-11 rounded-xl bg-indigo-50 text-indigo-700 flex items-center justify-center">
            <ShieldAlert className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-lg font-bold text-[#0B132B]">
              Something went wrong
            </h1>
            <p className="text-sm text-[#4A5878] leading-relaxed break-words">
              {this.state.message}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#081024] text-white text-sm font-medium inline-flex items-center gap-2 hover:bg-[#132245] transition-colors cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" aria-hidden="true" />
              <span>Reload page</span>
            </button>
            <a
              href={`mailto:${SITE_CONFIG.support.email}`}
              className="min-h-[44px] px-3 py-2.5 text-sm font-medium text-indigo-700 hover:text-indigo-900 inline-flex items-center"
            >
              Contact support
            </a>
          </div>
        </div>
      </div>
    );
  }
}
