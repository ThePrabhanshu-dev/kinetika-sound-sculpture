import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  detail: string;
}

/** Last-resort recovery panel for render failures. */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, detail: '' };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return {
      hasError: true,
      detail: error instanceof Error ? error.message : 'Unknown render error',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[KINETIKA] Interface error', error, info);
  }

  render(): ReactNode {
    if (!this.state.hasError) return this.props.children;
    return (
      <div className="recovery-overlay" role="alert">
        <section className="recovery-panel">
          <div className="recovery-panel__brand">KINETIKA</div>
          <p className="eyebrow">STUDIO RECOVERY</p>
          <h1 className="recovery-panel__title">The interface stopped unexpectedly.</h1>
          <p className="recovery-panel__copy">
            Your sculpture document is still in this browser tab. Reload the studio to rebuild the scene and physics
            world.
          </p>
          <pre className="recovery-panel__detail mono">{this.state.detail}</pre>
          <div className="recovery-panel__actions">
            <button type="button" className="btn btn--primary" onClick={() => window.location.reload()}>
              Reload studio
            </button>
          </div>
        </section>
      </div>
    );
  }
}
