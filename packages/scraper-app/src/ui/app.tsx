import { useEffect, useLayoutEffect, useRef, type ReactElement } from 'react';
import { Spinner } from './components/accounter.js';
import { AppShell, type RunSignal } from './components/app-shell.js';
import { ErrorBoundary } from './components/error-boundary.js';
import { UnsavedBanner } from './components/unsaved-banner.js';
import { useVault, VaultProvider } from './contexts/vault-context.js';
import { useVaultData, VaultDataProvider } from './contexts/vault-data.js';
import { checkBusiness } from './lib/api.js';
import { capitalize } from './lib/format.js';
import { useScreen, type Screen } from './lib/screens.js';
import { useHistory } from './lib/use-history.js';
import { isFinished, useRunSocket, type UseRunSocketResult } from './lib/ws.js';
import { Businesses } from './screens/businesses.js';
import { History } from './screens/history.js';
import { Run } from './screens/run.js';
import { Settings } from './screens/settings.js';
import { Sources } from './screens/sources.js';
import { VaultSetup } from './screens/vault-setup.js';
import { VaultUnlock } from './screens/vault-unlock.js';
import { Welcome } from './screens/welcome.js';

const APP_NAME = 'Accounter Scraper';

function AppContent(): ReactElement {
  const { phase } = useVault();

  // The next vault opens on the Run screen, not on the one the last vault was left at.
  useEffect(() => {
    if (phase === 'welcome' && window.location.hash) {
      window.history.replaceState(null, '', window.location.pathname);
    }
  }, [phase]);

  switch (phase) {
    case 'loading':
      return (
        <div className="flex min-h-screen items-center justify-center bg-hc-canvas text-hc-fg-3">
          <Spinner className="size-6" />
        </div>
      );
    case 'welcome':
      return (
        <ErrorBoundary label="Welcome">
          <Welcome />
        </ErrorBoundary>
      );
    case 'unlocking':
      return (
        <ErrorBoundary label="VaultUnlock">
          <VaultUnlock />
        </ErrorBoundary>
      );
    case 'creating':
      return (
        <ErrorBoundary label="VaultSetup">
          <VaultSetup />
        </ErrorBoundary>
      );
    case 'unlocked':
      return (
        <ErrorBoundary label="App">
          <VaultDataProvider>
            <OpenVault />
          </VaultDataProvider>
        </ErrorBoundary>
      );
  }
}

/**
 * A vault from before it could hold several businesses knows its one API key, not whose it is.
 * Accounter says so when the key is checked, so each unnamed business is checked once.
 */
function useBusinessNames(): void {
  const { businesses } = useVaultData();
  const asked = useRef(new Set<string>());
  useEffect(() => {
    for (const { id, accounterId } of businesses ?? []) {
      if (accounterId || asked.current.has(id)) continue;
      asked.current.add(id);
      // Without an answer it keeps its stand-in name; the Businesses screen says what is wrong.
      void checkBusiness(id).catch(() => undefined);
    }
  }, [businesses]);
}

/** A run adds the accounts it finds to the vault, which no request of this page announces. */
function useVaultFollowsRun({ taskStates, runStatus }: UseRunSocketResult): void {
  const { refreshChanges } = useVault();
  const { reload } = useVaultData();
  const waiting = [...taskStates]
    .filter(([, { status }]) => status === 'accounts-pending' || status === 'blocked')
    .map(([id]) => id)
    .join();
  useEffect(() => {
    if (runStatus === 'idle' && waiting === '') return;
    reload();
    void refreshChanges();
  }, [waiting, runStatus]);
}

function runSignalOf({ taskStates, runStatus }: UseRunSocketResult): RunSignal {
  const statuses = [...taskStates.values()].map(state => state.status);
  if (statuses.includes('otp-required')) return { tone: 'warning', label: 'needs a code' };
  if (statuses.some(s => s === 'accounts-pending' || s === 'restatements-pending')) {
    return { tone: 'warning', label: 'needs you' };
  }
  return runStatus === 'running' ? { tone: 'info', label: 'running' } : null;
}

/** Tells how the run goes in the browser tab, for a user who is in another one. */
function useRunTitle(socket: UseRunSocketResult, signal: RunSignal): void {
  const ended = [...socket.taskStates.values()].filter(s => isFinished(s.status)).length;
  let title = APP_NAME;
  if (signal?.tone === 'warning') title = `${signal.label} · ${APP_NAME}`;
  else if (signal) title = `${ended}/${socket.taskStates.size} done · ${APP_NAME}`;
  useEffect(() => {
    document.title = capitalize(title);
    return () => {
      document.title = APP_NAME;
    };
  }, [title]);
}

/** Each screen opens at its top, but the Run screen where the user left it. */
function useScrollPosition(screen: Screen): void {
  const run = useRef(0);
  useLayoutEffect(() => {
    if (screen !== 'run') {
      window.scrollTo(0, 0);
      return;
    }
    window.scrollTo(0, run.current);
    const remember = () => {
      run.current = window.scrollY;
    };
    window.addEventListener('scroll', remember, { passive: true });
    return () => window.removeEventListener('scroll', remember);
  }, [screen]);
}

function OpenVault(): ReactElement {
  const screen = useScreen();
  useScrollPosition(screen);
  // Here rather than in the Run screen: a run goes on while the user looks at another one.
  const socket = useRunSocket();
  const history = useHistory(socket.finished);
  const signal = runSignalOf(socket);
  useBusinessNames();
  useVaultFollowsRun(socket);
  useRunTitle(socket, signal);

  return (
    <AppShell screen={screen} runSignal={signal}>
      <UnsavedBanner />
      {/* Stays mounted, so what the user folded, ticked and typed is there when they come back. */}
      <div hidden={screen !== 'run'}>
        <ErrorBoundary label="Run">
          <Run socket={socket} history={history} />
        </ErrorBoundary>
      </div>
      {screen === 'sources' && (
        <ErrorBoundary label="Sources">
          <Sources />
        </ErrorBoundary>
      )}
      {screen === 'businesses' && (
        <ErrorBoundary label="Businesses">
          <Businesses />
        </ErrorBoundary>
      )}
      {screen === 'history' && (
        <ErrorBoundary label="History">
          <History history={history} />
        </ErrorBoundary>
      )}
      {screen === 'settings' && (
        <ErrorBoundary label="Settings">
          <Settings />
        </ErrorBoundary>
      )}
    </AppShell>
  );
}

export function App(): ReactElement {
  return (
    <VaultProvider>
      <AppContent />
    </VaultProvider>
  );
}
