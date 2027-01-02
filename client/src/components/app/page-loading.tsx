import { Component, lazy, Suspense, type ComponentType, type ReactNode } from "react";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { RowsLoading, Section } from "@/components/app/ui";

const loaders: (() => Promise<unknown>)[] = [];

/** A page fetched the first time it is opened, or quietly beforehand. */
export function page(load: () => Promise<{ default: ComponentType<any> }>) {
  loaders.push(load);
  return lazy(load) as unknown as () => React.JSX.Element;
}

/** Fetches a few pages while the phone is idle, so they open at once even if the signal drops. */
export function warmUp(pages: (() => Promise<unknown>)[]) {
  if ((navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return;
  const run = () => void pages.reduce((before, load) => before.then(() => load()).catch(() => undefined), Promise.resolve() as Promise<unknown>);
  "requestIdleCallback" in window ? window.requestIdleCallback(run, { timeout: 5000 }) : setTimeout(run, 2500);
}

const Waiting = () => (
  <div className="app-container"><div className="h-16 border-b bg-card" /><div className="mx-auto max-w-6xl px-4 py-6 md:px-8"><Section flush><RowsLoading rows={5} /></Section></div></div>
);

class Boundary extends Component<{ place: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidUpdate(before: { place: string }) { if (this.state.failed && before.place !== this.props.place) this.setState({ failed: false }); }
  render() {
    if (!this.state.failed) return this.props.children;
    // Usually no signal, or a newer version was published since the app was opened. Reloading fixes both.
    return (
      <main className="grid min-h-[70dvh] place-items-center p-6 text-center"><div role="alert" className="max-w-sm">
        <h1 className="text-xl font-semibold">This page didn't open</h1>
        <p className="mt-2 text-sm text-muted-foreground">Your connection may have dropped, or CrestManager was updated. Nothing you saved has been lost.</p>
        <Button className="mt-6" onClick={() => window.location.reload()}>Reload</Button>
      </div></main>
    );
  }
}

export function PageBoundary({ children }: { children: ReactNode }) {
  const [place] = useLocation();
  return <Boundary place={place}><Suspense fallback={<Waiting />}>{children}</Suspense></Boundary>;
}
