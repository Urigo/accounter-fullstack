import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Button } from './accounter.js';
import { Banner } from './honeycomb.js';

type Props = { children: ReactNode; label?: string };
type State = { error: Error | null };

/** Keeps a screen that breaks from taking the rest of the app with it. */
export class ErrorBoundary extends Component<Props, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error(`[ErrorBoundary:${this.props.label ?? 'unknown'}]`, error, info.componentStack);
  }

  override render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <Banner
        tone="danger"
        role="alert"
        className="m-4"
        title="Something went wrong on this screen"
        actions={
          <Button size="sm" variant="outline" onClick={() => window.location.reload()}>
            Reload
          </Button>
        }
      >
        <span className="hc-code-small wrap-anywhere">{error.message}</span>
      </Banner>
    );
  }
}
