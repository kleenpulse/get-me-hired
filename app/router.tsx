// A very small router. The app has a handful of screens and is served as
// static files with one redirect rule, so a routing library would add nothing.

import { useSyncExternalStore, type AnchorHTMLAttributes, type MouseEvent } from 'react';
import { hasGuard, mayLeave } from './leave-guards';
import { createLeaveFlow, type HistoryPort } from './leave-flow';

// The guards live in their own module (one entry per guard, the newest asked), so a test can reach them.
export { setLeaveGuard, unsavedScreen } from './leave-guards';

export type Route = 'today' | 'board' | 'drafts' | 'history' | 'applications' | 'bank' | 'profile' | 'data' | 'settings';

export const PATHS: Record<Route, string> = {
  today: '/',
  board: '/board',
  drafts: '/drafts',
  history: '/history',
  applications: '/applications',
  bank: '/bank',
  profile: '/profile',
  settings: '/settings',
  data: '/data',
};

function routeOf(pathname: string): Route {
  const path = pathname.replace(/\/+$/, '') || '/';
  const match = (Object.keys(PATHS) as Route[]).find((route) => PATHS[route] === path);
  return match ?? 'today';
}

// Leaving a screen with unsaved words is decided in app/leave-flow.ts; this is
// only the browser's side. The browser's Back and Forward buttons can't be
// stopped, only undone. This listener is added before any screen subscribes, so
// it runs first: when the flow puts the old address back, the change is hidden.
let moving = false;
const port: HistoryPort = {
  path: () => window.location.pathname,
  push: (path) => window.history.pushState(null, '', path),
  show: (path) => {
    window.history.pushState(null, '', path);
    moving = true;
    window.dispatchEvent(new PopStateEvent('popstate'));
    moving = false;
    // A new screen starts at its top, after a link or a confirmed Back alike.
    window.scrollTo({ top: 0 });
  },
};
const flow = createLeaveFlow(port, routeOf, { has: hasGuard, ask: mayLeave });
window.addEventListener('popstate', (event) => {
  if (moving) return;
  if (flow.onPopState() === 'undone') event.stopImmediatePropagation();
});

function subscribe(onChange: () => void): () => void {
  window.addEventListener('popstate', onChange);
  return () => window.removeEventListener('popstate', onChange);
}

/** Moves to a screen, asking first when the one shown holds unsaved words. `origin`: the control the ask grows from. */
export function navigate(route: Route, origin: Element | null = null): void {
  void flow.navigate(PATHS[route], origin);
}

export function useRoute(): Route {
  return useSyncExternalStore(subscribe, () => routeOf(window.location.pathname));
}

interface LinkProps extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> {
  to: Route;
}

/** A real link, so it can be opened in a new tab, that moves inside the app on a plain click. */
export function Link({ to, onClick, ...props }: LinkProps) {
  const handle = (event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event);
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return;
    }
    event.preventDefault();
    navigate(to, event.currentTarget);
  };
  return <a href={PATHS[to]} onClick={handle} {...props} />;
}
