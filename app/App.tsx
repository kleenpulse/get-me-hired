import { RefreshCw, TriangleAlert, WifiOff } from 'lucide-react';
import { LazyMotion, MotionConfig } from 'motion/react';
import { lazy, Suspense, useEffect } from 'react';
import { ConfirmHost } from '@/components/ConfirmDialog';
import { ScreenBoundary } from '@/components/ScreenBoundary';
import { Shell } from '@/components/Shell';
import { Banner, Button, Card, IconTile } from '@/components/ui';
import { useRoute, type Route } from './router';
import { Today } from './screens/Today';
import { Welcome } from './screens/Welcome';
import { useOnline } from './online';
import { applyUpdate, useUpdateReady } from './pwa';
import { useApp } from './state';
import { strings } from './strings';

// Today and Welcome load with the app. The other screens load the first time
// they're opened, so the first page load stays small.
const Board = lazy(() => import('./screens/Board').then((module) => ({ default: module.Board })));
const Drafts = lazy(() => import('./screens/Drafts').then((module) => ({ default: module.Drafts })));
const History = lazy(() => import('./screens/History').then((module) => ({ default: module.History })));
const Bank = lazy(() => import('./screens/Bank').then((module) => ({ default: module.Bank })));
const Applications = lazy(() => import('./screens/Applications').then((module) => ({ default: module.Applications })));
const Profile = lazy(() => import('./screens/Profile').then((module) => ({ default: module.Profile })));
const Data = lazy(() => import('./screens/Data').then((module) => ({ default: module.Data })));
const Settings = lazy(() => import('./screens/Settings').then((module) => ({ default: module.Settings })));

const loadMotionFeatures = () => import('./motion-features').then((module) => module.default);

const TITLES: Record<Route, string> = {
  today: strings.nav.today,
  board: strings.nav.board,
  drafts: strings.nav.drafts,
  history: strings.nav.history,
  applications: strings.nav.applications,
  bank: strings.nav.bank,
  profile: strings.nav.profile,
  data: strings.nav.data,
  settings: strings.nav.settings,
};

/**
 * Shown instead of the app when the saved data can't be opened. It must not
 * look like a first visit, and nothing is saved over the data (FRD §10.2).
 */
function LoadFailed({ reason }: { reason: 'broken' | 'newer' | 'blocked' }) {
  const { actions } = useApp();
  const text = strings.errors.load[reason];
  const blocked = strings.errors.load.blocked;
  return (
    <div className="flex min-h-dvh">
      <main className="flex flex-1 items-center justify-center bg-background p-gutter">
        <Card tone="rose" role="alert" className="flex w-full max-w-[560px] flex-col gap-4">
          <IconTile icon={TriangleAlert} className="bg-tint-rose-deep" />
          <h1 className="type-title">{text.title}</h1>
          <p className="max-w-[68ch] type-body">{text.body}</p>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="primary" onClick={() => window.location.reload()}>
              {text.action}
            </Button>
            {/* Only when nothing could be stored: there is no saved data to hide or overwrite. */}
            {reason === 'blocked' && (
              <Button onClick={actions.continueWithoutSaving} aria-describedby="continue-note">
                {blocked.continue}
              </Button>
            )}
          </div>
          {reason === 'blocked' && (
            <p id="continue-note" className="max-w-[68ch] text-ink-2 type-small">
              {blocked.continueNote}
            </p>
          )}
        </Card>
      </main>
    </div>
  );
}

export function App() {
  const { ready, data, saveFailed, loadFailed, savingOff, changedElsewhere, reloads, starts, actions } = useApp();
  const route = useRoute();
  const online = useOnline();
  const updateReady = useUpdateReady();
  const welcomed = data.settings.welcomeDone;

  useEffect(() => {
    document.title = welcomed ? `${TITLES[route]} · ${strings.appName}` : strings.appName;
  }, [route, welcomed]);

  if (!ready) {
    return (
      <p role="status" className="flex min-h-dvh items-center justify-center text-ink-2 type-body">
        {strings.loading}
      </p>
    );
  }

  if (loadFailed) return <LoadFailed reason={loadFailed} />;

  return (
    // `reducedMotion="user"` turns slides and springs off when the system asks (NFR-1).
    <MotionConfig reducedMotion="user">
      {/* motion's features load in their own chunk after the first paint (motion-features.ts). `strict`
          keeps any full `motion.*` component from pulling them back into the main chunk. */}
      <LazyMotion features={loadMotionFeatures} strict>
      {/* The one host for every confirm (app/confirm.ts): with none mounted, an ask is a no. */}
      <ConfirmHost />
      {!welcomed ? (
        <Welcome />
      ) : (
        <Shell route={route}>
          {(saveFailed || savingOff) && (
            <div role="alert" className="mb-gutter">
              <Banner tone={savingOff ? 'warning' : 'failure'} icon={TriangleAlert}>
                {savingOff ? strings.errors.savingOff : strings.errors.storage}
              </Banner>
            </div>
          )}
          {/* FRD §10.2 "Offline": leads still work here, hunts need a connection. */}
          {!online && (
            <div role="status" className="mb-gutter">
              <Banner icon={WifiOff}>{strings.offline}</Banner>
            </div>
          )}
          {/* A new version installed in the background (FR-1.3). It takes over only on Reload. */}
          {updateReady && (
            <div role="status" className="mb-gutter">
              <Banner icon={RefreshCw} action={<Button onClick={applyUpdate}>{strings.update.reload}</Button>}>
                {strings.update.ready}
              </Banner>
            </div>
          )}
          {/* A save here was refused because another tab saved first (storage.ts). */}
          {changedElsewhere && (
            <div role="status" className="mb-gutter">
              <Banner
                icon={RefreshCw}
                action={<Button onClick={actions.dismissChangedElsewhere}>{strings.errors.dismiss}</Button>}
              >
                {changedElsewhere === 'draft-kept'
                  ? strings.errors.draftKept
                  : changedElsewhere === 'keys-locked'
                    ? strings.errors.keysLocked
                    : changedElsewhere === 'both-notes'
                      ? strings.errors.bothNotes
                      : strings.errors.changedElsewhere}
              </Banner>
            </div>
          )}
          {/* A screen stays when another tab's data is read in, and shows what is saved now: what the user has in hand (an
              open question or panel, a filter, the focus) isn't lost to a note saved next door. It starts over only when the
              tab does. Data and Settings still start over at each read, since their fields keep a copy of what they show. */}
          {route === 'today' && <Today key={starts} />}
          <ScreenBoundary resetKey={route}>
            <Suspense
              fallback={
                <p role="status" className="px-2 pt-2 text-ink-2 type-body">
                  {strings.loadingScreen}
                </p>
              }
            >
              {route === 'board' && <Board key={starts} />}
              {route === 'drafts' && <Drafts />}
              {route === 'history' && <History key={starts} />}
              {/* No key: the import's choices stay, and the bank shown is always the newest. */}
              {route === 'bank' && <Bank />}
              {/* No key either: a half-typed new application must survive another tab's save. */}
              {route === 'applications' && <Applications />}
              {/* Its form takes a profile saved in another tab by itself (profile-follow.ts), so a CV on its way to the AI, the
                  question before it and a typed address stay. */}
              {route === 'profile' && <Profile key={starts} />}
              {route === 'data' && <Data key={reloads} />}
              {route === 'settings' && <Settings key={reloads} />}
            </Suspense>
          </ScreenBoundary>
        </Shell>
      )}
      </LazyMotion>
    </MotionConfig>
  );
}
