import {Component, type ErrorInfo, type ReactNode} from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = {hasError: false, message: ''};

  static getDerivedStateFromError(error: Error): State {
    let readable = error.message || 'An unexpected application error occurred.';
    try {
      const parsed = JSON.parse(error.message) as {error?: string; operationType?: string; path?: string};
      if (parsed.error && parsed.operationType) {
        readable = `Database ${parsed.operationType} failed on ${parsed.path ?? 'resource'}: ${parsed.error}`;
      }
    } catch {
      // Keep original error message
    }
    return {hasError: true, message: readable};
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('SatChange ErrorBoundary caught:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-white border border-slate-200 rounded-xl p-8">
            <h1 className="text-xl font-semibold text-slate-900">Unable to complete request</h1>
            <p className="mt-3 text-sm text-slate-600 leading-relaxed">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-6 px-4 py-2 text-sm font-medium text-white bg-sky-700 hover:bg-sky-800 rounded-lg transition-colors"
            >
              Reload SatChange
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
