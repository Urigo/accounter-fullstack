import type { ReactElement } from 'react';
import { Alert, AlertDescription, AlertTitle } from '../ui/alert.js';

interface Props {
  /** The number of records the query asked for, and so the most it can have returned */
  limit: number;
}

/** Tells the reader that a ledger list stopped at its limit, so older or newer rows may be missing */
export function LedgerTruncationNotice({ limit }: Props): ReactElement {
  return (
    <Alert data-testid="ledger-truncation" className="mb-4">
      <AlertTitle>Ledger records may be incomplete</AlertTitle>
      <AlertDescription>
        Showing the first {limit.toLocaleString('en-US')} records, which is the most this list
        loads. More records match than are shown.
      </AlertDescription>
    </Alert>
  );
}
