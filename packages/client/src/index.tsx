import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { publicPageOfPath } from './components/landing/public-pages.js';
import { LandingPage, routes, TopicPage } from './router/config.js';
import { SessionApp } from './session-app.js';
import './index.css';
import 'json-bigint-patch';
import { authMode } from './lib/auth-mode.js';
import { installStaleChunkReload } from './lib/stale-chunk-reload.js';

// A tab opened before a deploy reloads when it asks for a chunk the new build no longer has.
installStaleChunkReload();

const rootElement = document.getElementById('root');
const root = createRoot(rootElement!);

// Create router with object-based configuration
const router = createBrowserRouter(routes);

const App = authMode === 'dev' ? RouterProvider : SessionApp;

/**
 * Whether a public page in the HTML is on screen, to be drawn over. The script beside it
 * (`landing-head.ts`) hides the landing page from somebody with a session, whose page is not that
 * one. A topic page is for them too, and has no such script.
 */
function showsPublicPage(): boolean {
  return (
    !!rootElement?.querySelector('[data-prerendered]') &&
    document.documentElement.dataset.session === undefined &&
    authMode !== 'dev'
  );
}

/**
 * A public page arrives written into the HTML (`landing-head.ts`), and the first render replaces
 * it. So that render waits until it can draw the same page: before that it would draw a blank one.
 */
async function publicPageIsReady(): Promise<void> {
  const page = publicPageOfPath(window.location.pathname)?.topic ? TopicPage : LandingPage;
  // A chunk that fails to load is reported by the route, once rendered.
  await Promise.allSettled([page.preload(), routerIsInitialized()]);
}

function routerIsInitialized(): Promise<void> {
  return new Promise(resolve => {
    if (router.state.initialized) {
      resolve();
      return;
    }
    const unsubscribe = router.subscribe(state => {
      if (state.initialized) {
        unsubscribe();
        resolve();
      }
    });
  });
}

function renderApp(): void {
  root.render(
    <StrictMode>
      <App router={router} />
    </StrictMode>,
  );
}

// Not a top-level `await`: with one in the entry, the bundler splits the first download into dozens
// of files.
if (showsPublicPage()) {
  void publicPageIsReady().then(renderApp);
} else {
  renderApp();
}
