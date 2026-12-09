"use client";

import { Component, type ReactNode } from "react";

/** If the game ever breaks in this browser, it says so with a way back in, instead of a blank screen. */
export class GameGuard extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false };
  static getDerivedStateFromError() { return { broken: true }; }
  componentDidCatch(e: unknown) { console.error("[game]", e); }
  render() {
    if (!this.state.broken) return this.props.children;
    return (
      <div className="fixed inset-0 z-[35] flex items-center justify-center bg-background p-6 text-center">
        <div>
          <p className="text-lg font-semibold">The game stopped working on this screen</p>
          <p className="mb-4 text-sm text-muted-foreground">Your place in the game is kept.</p>
          <button type="button" onClick={() => window.location.reload()} className="rounded-lg bg-violet-600 px-4 py-2 text-sm font-semibold text-white">Reload the game</button>
        </div>
      </div>
    );
  }
}
