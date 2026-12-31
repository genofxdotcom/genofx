import React from "react";

/** Wraps one page section. If it throws, only that section shows a notice; the rest of the page still renders. */
export class SectionGuard extends React.Component<{ name: string; children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: Error) { console.error(`[SectionGuard:${this.props.name}]`, error.message, error.stack); }
  render() {
    if (this.state.failed) {
      return <p className="rounded-xl bg-card px-4 py-3 text-sm text-muted-foreground ring-1 ring-border/60">This section could not load. Refresh to try again.</p>;
    }
    return this.props.children;
  }
}

/** Use for anything that might not be an array when it arrives from the API. */
export function asArray<T = any>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}
