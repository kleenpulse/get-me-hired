// The app shell: a black rail with labelled items on wide screens and a
// bottom bar on narrow ones (DESIGN.md, Layout). Nothing is outlined.

import { BriefcaseBusiness, CalendarCheck, Columns3, Database, Ellipsis, FileCheck, History, Library, Settings, UserRound } from 'lucide-react';
import * as m from 'motion/react-m';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { TAB_SPRING } from '@/app/motion';
import { useOnline } from '@/app/online';
import { Link, type Route } from '@/app/router';
import { useApp } from '@/app/state';
import { strings } from '@/app/strings';
import { cx, SignalDot, type Icon } from './ui';

// DESIGN.md: the rail is Today, Board, Draft checker, History, then the pinned ones at its foot.
// The bottom bar is Today, Board, Draft checker and More, which holds the rest.
const ITEMS: { route: Route; label: string; icon: Icon; pinned?: boolean; inMoreOnBar?: boolean }[] = [
  { route: 'today', label: strings.nav.today, icon: CalendarCheck },
  { route: 'board', label: strings.nav.board, icon: Columns3 },
  { route: 'drafts', label: strings.nav.drafts, icon: FileCheck },
  { route: 'history', label: strings.nav.history, icon: History, inMoreOnBar: true },
  { route: 'applications', label: strings.nav.applications, icon: BriefcaseBusiness, inMoreOnBar: true },
  { route: 'bank', label: strings.nav.bank, icon: Library, inMoreOnBar: true },
  { route: 'profile', label: strings.nav.profile, icon: UserRound, pinned: true },
  { route: 'data', label: strings.nav.data, icon: Database, pinned: true },
  { route: 'settings', label: strings.nav.settings, icon: Settings, pinned: true },
];

function NavItem({ item, active, bar }: { item: (typeof ITEMS)[number]; active: boolean; bar?: boolean }) {
  const Glyph = item.icon;
  return (
    <Link
      to={item.route}
      aria-current={active ? 'page' : undefined}
      className={cx(
        'relative flex items-center no-underline transition-colors duration-150 ease-out-quint',
        bar ? 'min-h-14 min-w-0 flex-1 flex-col justify-center gap-1 rounded-tile text-center type-tab' : 'min-h-10 gap-3 rounded-pill px-3 type-button',
        active ? 'text-inverse-foreground' : 'text-ink-2 hover:text-foreground',
      )}
    >
      {/* One shared inverse pill that slides between items. */}
      {active && (
        <m.span
          layoutId={bar ? 'nav-pill-bar' : 'nav-pill-rail'}
          // Measured only when another screen is chosen: when its item moves for another reason (a larger text size), the
          // marker stays on it, and doesn't slide after it. The item's own route, never a constant: the marker slides only
          // between two different values.
          layoutDependency={item.route}
          aria-hidden
          className={cx('absolute inset-0 bg-inverse', bar ? 'rounded-tile' : 'rounded-pill')}
          transition={TAB_SPRING}
        />
      )}
      <Glyph size={18} strokeWidth={1.75} aria-hidden className="relative shrink-0" />
      <span className="relative">{item.label}</span>
    </Link>
  );
}

/** The foot of the rail: the key, the storage and the connection, as readouts. */
function RailReadouts() {
  const { keyProviders, keyLock, persistence } = useApp();
  const online = useOnline();
  const key = keyLock === 'locked' ? strings.nav.keysLocked : keyProviders.length > 0 ? strings.nav.keySaved : strings.nav.noKey;
  return (
    <div className="flex flex-col gap-1 px-3 pt-3 text-ink-2 type-readout">
      <span>{key}</span>
      {persistence !== 'unknown' && (
        <span className="flex items-center gap-2">
          {persistence === 'granted' ? strings.nav.storageKept : strings.nav.storageNotKept}
          {persistence !== 'granted' && <SignalDot />}
        </span>
      )}
      {!online && (
        <span className="flex items-center gap-2">
          {strings.nav.offline}
          <SignalDot />
        </span>
      )}
    </div>
  );
}

export function Shell({ route, children }: { route: Route; children: ReactNode }) {
  const main = ITEMS.filter((item) => !item.pinned);
  const pinned = ITEMS.filter((item) => item.pinned);

  return (
    <div className="min-h-dvh bg-background">
      <a
        href="#main"
        className="sr-only rounded-pill bg-inverse px-4 py-2 text-inverse-foreground focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50"
      >
        {strings.skipToContent}
      </a>

      <div className="mx-auto flex min-h-dvh max-w-[1600px]">
        {/* The rail: a rounded panel set 8px in from the window edge, in a column that keeps its place beside the page.
            It is `fixed` with `layoutScroll`, and never sticky: only then does motion leave the page's scroll out when it
            measures the marker. On Back and Forward the browser puts the scroll back between two of those measures, and
            the marker would fly in from as far away as the page was scrolled. On paper it is `absolute`, since a fixed
            element is printed on every page.
            Its column is no place for the browser to hold on to: empty, and as tall as the page, it is the first thing
            found on the screen and never moves, so whatever came in above pushed down what the user was reading. */}
        <div className="m-2 hidden w-52 shrink-0 [overflow-anchor:none] lg:block">
          <m.nav
            layoutScroll
            aria-label={strings.nav.label}
            className="on-rail fixed top-2 flex h-[calc(100dvh-16px)] w-52 flex-col gap-1 overflow-y-auto rounded-frame p-3 print:absolute"
          >
            <p className="px-3 pt-2 pb-4 type-card-title">{strings.appName}</p>
            {main.map((item) => (
              <NavItem key={item.route} item={item} active={item.route === route} />
            ))}
            <span aria-hidden className="mt-auto" />
            {pinned.map((item) => (
              <NavItem key={item.route} item={item} active={item.route === route} />
            ))}
            <RailReadouts />
          </m.nav>
        </div>

        <main id="main" tabIndex={-1} className="min-w-0 flex-1 p-gutter pb-[calc(64px+2*var(--gutter))] outline-none lg:py-6 lg:pr-6 lg:pl-4">
          {children}
        </main>
      </div>

      {/* The bar holds the main items plus "More" (DESIGN.md, Shell). `layoutScroll` for the same reason as the rail's. */}
      <m.nav
        layoutScroll
        aria-label={strings.nav.label}
        className="fixed inset-x-0 bottom-0 z-30 flex h-16 items-center gap-1 bg-card px-2 lg:hidden"
      >
        {main
          .filter((item) => !item.inMoreOnBar)
          .map((item) => (
            <NavItem key={item.route} item={item} active={item.route === route} bar />
          ))}
        <MoreMenu items={[...main.filter((item) => item.inMoreOnBar), ...pinned]} route={route} />
      </m.nav>
    </div>
  );
}

/** "More" on the bottom bar: the pinned items, in a small panel above the bar. */
function MoreMenu({ items, route }: { items: typeof ITEMS; route: Route }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const wrapper = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const active = items.some((item) => item.route === route);

  // Close on a choice (the route changes), on Escape, or on a tap outside.
  useEffect(() => setOpen(false), [route]);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      button.current?.focus();
    };
    const onPointer = (event: PointerEvent) => {
      if (!wrapper.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointer);
    };
  }, [open]);

  return (
    <div ref={wrapper} className="relative flex min-h-14 flex-1">
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen(!open)}
        className={cx(
          'relative flex flex-1 cursor-pointer flex-col items-center justify-center gap-1 rounded-tile text-center type-tab',
          active || open ? 'bg-inverse text-inverse-foreground' : 'text-ink-2 hover:text-foreground',
        )}
      >
        <Ellipsis size={18} strokeWidth={1.75} aria-hidden />
        <span>{strings.nav.more}</span>
      </button>
      {/* After its button, so Tab moves from More into its links (WCAG 2.4.3). It still shows above the bar. */}
      {open && (
        <div id={panelId} className="on-float absolute right-0 bottom-[calc(100%+8px)] flex w-44 flex-col gap-1 rounded-card p-2">
          {items.map((item) => {
            const Glyph = item.icon;
            const current = item.route === route;
            return (
              <Link
                key={item.route}
                to={item.route}
                aria-current={current ? 'page' : undefined}
                className={cx(
                  'flex min-h-10 items-center gap-3 rounded-pill px-3 no-underline type-button',
                  current ? 'bg-inverse text-inverse-foreground' : 'hover:bg-card',
                )}
              >
                <Glyph size={18} strokeWidth={1.75} aria-hidden />
                {item.label}
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
