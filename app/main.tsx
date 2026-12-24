import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@/styles/global.css';
import { App } from './App';
import { applyDisplay, readDisplayCopy } from './display';
import { mountHeldEnter } from './held-enter';
import { mountLastPress } from './last-press';
import { registerServiceWorker } from './pwa';
import { mountScrollbar } from './scrollbar';
import { mountSecondPress } from './second-press';
import { AppProvider } from './state';

// The theme and text size, before the first paint, so the page doesn't flash (see display.ts).
applyDisplay(readDisplayCopy());

const root = document.getElementById('root');
if (!root) throw new Error('The page has no #root element');

// Offline use and install (FR-1.3), in production builds only.
registerServiceWorker();

// The overlay page scrollbar. The native one is hidden in global.css.
mountScrollbar();

// A double click never presses what slid under the pointer.
mountSecondPress();

// A held Enter presses a button once, wherever the focus goes next.
mountHeldEnter();

// What the user did last, so a late answer never takes them back to a place they left.
mountLastPress();

createRoot(root).render(
  <StrictMode>
    <AppProvider>
      <App />
    </AppProvider>
  </StrictMode>,
);
