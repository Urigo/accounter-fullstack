import type { ReactElement } from 'react';
import { Alert, AlertDescription, AlertTitle } from '../ui/alert.js';

interface Props {
  /** The number of records the query asked for, and so the most it can have returned */
  limit: number;
}

/** Tells the reader that a ledger list stopped at its limit: it is oldest first, so newer rows may be missing */
export function LedgerTruncationNotice({ limit }: Props): ReactElement {
  return (
    <Alert data-testid="ledger-truncation" className="mb-4">
      <AlertTitle>Ledger records may be incomplete</AlertTitle>
      <AlertDescription>
        Showing the oldest {limit.toLocaleString('en-US')} records; newer records may be missing.
        Narrow the period to see them.
      </AlertDescription>
    </Alert>
  );
}
