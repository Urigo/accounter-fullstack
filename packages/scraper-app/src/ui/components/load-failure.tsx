import type { ReactElement } from 'react';
import { useVaultData } from '../contexts/vault-data.js';
import { Button } from './accounter.js';
import { Banner } from './honeycomb.js';

/** Shown on a screen whose part of the vault could not be read. */
export function LoadFailure({ what }: { what: string }): ReactElement | null {
  const { failed, reload } = useVaultData();
  if (!failed) return null;
  return (
    <Banner
      tone="danger"
      role="alert"
      title={`Could not load ${what}`}
      actions={
        <Button size="sm" variant="outline" onClick={reload}>
          Try again
        </Button>
      }
    />
  );
}
