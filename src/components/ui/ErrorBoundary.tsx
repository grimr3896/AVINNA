import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { Button, Surface } from './primitives.tsx';

interface ErrorBoundaryProps {
  children: ReactNode;
  onReset?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message || 'An unexpected interface error occurred.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[AVINNA UI ErrorBoundary]', error, info.componentStack);
  }

  private handleReset = () => {
    this.setState({ hasError: false, errorMessage: '' });
    this.props.onReset?.();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#0B0B0F] text-[#F4F4F8] flex items-center justify-center p-4 sm:p-6">
          <Surface className="w-full max-w-lg p-6 sm:p-8 space-y-5">
            <div className="flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-lg bg-[#231217] border border-[#DC2626]/40 text-[#FCA5A5] flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="space-y-1.5 min-w-0">
                <h1 className="font-display text-xl font-semibold text-white">
                  Workspace Render Interrupted
                </h1>
                <p className="text-sm text-[#9E9EB2] leading-relaxed">
                  AVINNA encountered an unexpected UI error and prevented a blank screen. Your saved
                  projects and media assets remain intact.
                </p>
              </div>
            </div>

            <div className="rounded-lg bg-[#101016] border border-white/[0.08] px-3.5 py-2.5 text-xs font-mono text-[#FCA5A5] break-words">
              {this.state.errorMessage}
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Button variant="primary" onClick={this.handleReset}>
                <RotateCcw className="w-4 h-4" />
                Recover View
              </Button>
              <Button
                variant="secondary"
                onClick={() => {
                  window.location.assign('/studio');
                }}
              >
                Return to Creative Studio
              </Button>
            </div>
          </Surface>
        </div>
      );
    }

    return this.props.children;
  }
}
