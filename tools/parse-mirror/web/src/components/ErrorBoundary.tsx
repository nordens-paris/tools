import { Component, type ReactNode } from 'react';

/**
 * Shows a message in place of a page that failed to load or draw, instead of React clearing the whole app. Another
 * `resetKey` (the address) tries again.
 */
export class ErrorBoundary extends Component<{ children: ReactNode; resetKey: string }, { failed?: Error }> {
  state: { failed?: Error } = {};

  static getDerivedStateFromError(failed: Error) {
    return { failed };
  }

  componentDidUpdate(before: { resetKey: string }) {
    if (this.state.failed && before.resetKey !== this.props.resetKey) this.setState({ failed: undefined });
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="banner error" role="alert">
        This page couldn't be shown ({this.state.failed.message}).{' '}
        <button className="btn small" onClick={() => window.location.reload()}>
          Reload
        </button>
      </div>
    );
  }
}
