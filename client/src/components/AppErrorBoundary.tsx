import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  failed: boolean;
}

export class AppErrorBoundary extends Component<Props, State> {
  public state: State = { failed: false };

  public static getDerivedStateFromError(): State {
    return { failed: true };
  }

  public componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Campus360 UI error', { error: error.message, component: info.componentStack });
  }

  public render(): ReactNode {
    if (this.state.failed) {
      return (
        <main className="main-container" role="alert">
          <div className="card">
            <h1>Campus360 encountered an unexpected problem</h1>
            <p>
              Refresh the page to start a new in-memory session. Progress may not be recoverable
              until you import a saved JSON file.
            </p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => window.location.reload()}
            >
              Reload Campus360
            </button>
          </div>
        </main>
      );
    }
    return this.props.children;
  }
}
