import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Button } from './Button';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let display = 'An unexpected error occurred in this workspace.';
    try {
      const parsed = JSON.parse(error.message) as { error?: string; path?: string };
      if (parsed?.error) {
        display = parsed.error.includes('permission')
          ? 'Permission denied for this workspace action. Please sign in or verify your access.'
          : parsed.error;
      }
    } catch {
      if (error.message && !error.message.includes('{')) {
        display = error.message;
      }
    }
    return { hasError: true, message: display };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('Sticksmartix ErrorBoundary caught:', error, info.componentStack);
  }

  render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[var(--app-bg)] px-4 py-12">
          <div className="w-full max-w-md rounded-[12px] border border-[var(--border)] bg-[var(--surface)] p-6 text-center shadow-[var(--shadow-card)]">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[var(--danger-bg)] text-[var(--danger)]">
              <AlertTriangle className="h-6 w-6" aria-hidden="true" />
            </div>
            <h1 className="mt-4 text-[18px] font-semibold text-[var(--text-primary)]">
              Unable to load view
            </h1>
            <p className="mt-2 text-[13px] leading-[20px] text-[var(--text-secondary)]">
              {this.state.message}
            </p>
            <div className="mt-6 flex justify-center gap-3">
              <Button
                variant="primary"
                leftIcon={<RefreshCw className="h-4 w-4" />}
                onClick={() => {
                  this.setState({ hasError: false, message: '' });
                  window.location.assign('/login');
                }}
              >
                Return to sign in
              </Button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
