import { Component } from 'react';

export class RootErrorBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="grid min-h-screen place-items-center bg-background p-6 text-foreground">
        <div className="max-w-md space-y-3 rounded-lg border bg-card p-6">
          <h1 className="text-lg font-semibold">The portal could not display this page</h1>
          <p className="text-sm text-muted-foreground">Reload the page to try again.</p>
          <button className="rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground" onClick={()=>window.location.reload()}>Reload page</button>
        </div>
      </main>
    );
  }
}
