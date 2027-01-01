import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import type { Settings } from '../../server/vault.js';
import type { BusinessSummary } from '../../shared/types.js';
import {
  fetchAccounts,
  fetchBusinesses,
  getSources,
  loadSettings,
  vaultEvents,
  type VaultAccount,
} from '../lib/api.js';
import type { SourceConfig } from '../lib/source-types.js';
import { sortSources } from '../lib/sources.js';

/** The open vault's contents. Each is null until it is read for the first time. */
export type VaultContents = {
  sources: SourceConfig[] | null;
  accounts: VaultAccount[] | null;
  businesses: BusinessSummary[] | null;
  settings: Settings | null;
};

export type VaultData = VaultContents & {
  /** The last attempt to read some of it failed. */
  failed: boolean;
  /** Reads it all again: also a run changes the vault, by adding the accounts it finds. */
  reload: () => void;
  /** Shows the new list a change was answered with, without waiting for the next reading. */
  apply: (changed: Partial<VaultContents>) => void;
};

export const VaultDataContext = createContext<VaultData | null>(null);

const NOTHING_READ: VaultContents = {
  sources: null,
  accounts: null,
  businesses: null,
  settings: null,
};

/** One copy of the vault's contents for all screens, read again whenever any tab changes it. */
export function VaultDataProvider({ children }: { children: ReactNode }): ReactElement {
  const [contents, setContents] = useState(NOTHING_READ);
  const [failed, setFailed] = useState(false);
  // Answers can arrive out of order, so only the latest reading applies.
  const latest = useRef(0);

  const reload = useCallback(() => {
    const reading = ++latest.current;
    const orNull = <T,>(request: Promise<T>) => request.catch(() => null);
    void Promise.all([
      orNull(getSources<SourceConfig>()),
      orNull(fetchAccounts()),
      orNull(fetchBusinesses()),
      orNull(loadSettings()),
    ]).then(([sources, accounts, businesses, settings]) => {
      if (reading !== latest.current) return;
      setContents(previous => ({
        sources: sources ? sortSources(sources) : previous.sources,
        accounts: accounts ?? previous.accounts,
        businesses: businesses ?? previous.businesses,
        settings: settings ?? previous.settings,
      }));
      setFailed(!sources || !accounts || !businesses || !settings);
    });
  }, []);

  useEffect(() => {
    reload();
    vaultEvents.addEventListener('vault-changed', reload);
    vaultEvents.addEventListener('vault-remote', reload);
    return () => {
      latest.current += 1;
      vaultEvents.removeEventListener('vault-changed', reload);
      vaultEvents.removeEventListener('vault-remote', reload);
    };
  }, [reload]);

  const apply = useCallback((changed: Partial<VaultContents>) => {
    setContents(previous => ({
      ...previous,
      ...changed,
      ...(changed.sources && { sources: sortSources(changed.sources) }),
    }));
  }, []);

  const value = useMemo(
    () => ({ ...contents, failed, reload, apply }),
    [contents, failed, reload, apply],
  );
  return <VaultDataContext.Provider value={value}>{children}</VaultDataContext.Provider>;
}

export function useVaultData(): VaultData {
  const value = useContext(VaultDataContext);
  if (!value) throw new Error('useVaultData must be used inside VaultDataProvider');
  return value;
}
