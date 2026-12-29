import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { App } from './App.tsx';
import { loadGame } from './game.ts';
import { startTitleTips } from './titleTips.ts';
import './styles.css';

// A tab left open over an update asks for page parts that are gone: reload it once to get the new version. Not again
// within a minute, in case the part is missing for another reason (then the page says so, ErrorBoundary.tsx).
window.addEventListener('vite:preloadError', (event) => {
  try {
    const KEY = 'parse-mirror:reloaded';
    if (Date.now() - Number(sessionStorage.getItem(KEY)) < 60_000) return;
    sessionStorage.setItem(KEY, String(Date.now()));
  } catch {
    return;
  }
  event.preventDefault();
  window.location.reload();
});

startTitleTips(document.getElementById('root')!);

// Links (Warcraft Logs, Wowhead) depend on the game version the server is set up for.
void loadGame().then(() =>
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  ),
);
