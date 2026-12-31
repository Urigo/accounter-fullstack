import { useEffect, useState } from 'react';
import type { BusinessSummary } from '../../shared/types.js';
import { fetchBusinesses, vaultEvents } from './api.js';

export type UseBusinessesResult = {
  /** Null until they are read for the first time. */
  businesses: BusinessSummary[] | null;
  /** The last attempt to read them failed. */
  failed: boolean;
};

/** The vault's businesses, read again whenever this tab or another one changes the vault. */
export function useBusinesses(): UseBusinessesResult {
  const [result, setResult] = useState<UseBusinessesResult>({ businesses: null, failed: false });

  useEffect(() => {
    // Answers can arrive out of order, so only the latest request's applies.
    let latest = 0;
    const load = async () => {
      const request = ++latest;
      const businesses = await fetchBusinesses().catch(() => null);
      if (request !== latest) return;
      setResult(previous =>
        businesses
          ? { businesses, failed: false }
          : { businesses: previous.businesses, failed: true },
      );
    };
    const reload = () => void load();
    reload();
    vaultEvents.addEventListener('vault-changed', reload);
    vaultEvents.addEventListener('vault-remote', reload);
    return () => {
      latest = -1;
      vaultEvents.removeEventListener('vault-changed', reload);
      vaultEvents.removeEventListener('vault-remote', reload);
    };
  }, []);

  return result;
}
