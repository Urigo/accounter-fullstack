import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { Auth0App } from './auth0-app.js';
import { OwnSessionApp } from './own-session-app.js';
import { routes } from './router/config.js';
import './index.css';
import 'json-bigint-patch';
import { installStaleChunkReload } from './lib/stale-chunk-reload.js';

// A tab opened before a deploy reloads when it asks for a chunk the new build no longer has.
installStaleChunkReload();

const rootElement = document.getElementById('root');
const root = createRoot(rootElement!);

// Create router with object-based configuration
const router = createBrowserRouter(routes);

// `authMode`, written out for the bundler, which then leaves out the ways in this build does not use.
const App =
  import.meta.env.VITE_DEV_AUTH === '1'
    ? RouterProvider
    : import.meta.env.VITE_AUTH_SESSIONS === '1'
      ? OwnSessionApp
      : Auth0App;

root.render(
  <StrictMode>
    <App router={router} />
  </StrictMode>,
);
