import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Unhandled app error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#0B0D0C] text-[#F3F4F1] flex items-center justify-center px-6">
          <div className="max-w-sm w-full text-center space-y-5">
            <h1 className="font-display text-2xl font-semibold">Algo salió mal</h1>
            <p className="text-sm text-[#A1A8A3]">
              Ocurrió un inconveniente inesperado al mostrar la página.
            </p>
            <button
              type="button"
              onClick={() => window.location.assign('/')}
              className="inline-flex items-center justify-center px-5 py-2.5 rounded-full bg-[#F3F4F1] text-[#0B0D0C] text-sm font-semibold hover:opacity-90 transition-opacity"
            >
              Volver al inicio
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
