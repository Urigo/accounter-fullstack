import { useEffect, useState, type ReactElement } from 'react';
import { useVaultData } from '../../contexts/vault-data.js';
import { screenHref } from '../../lib/screens.js';
import type { SourceConfig } from '../../lib/source-types.js';
import { accountName, findAccount } from '../../lib/sources.js';
import type { TaskState } from '../../lib/ws.js';
import { Button } from '../accounter.js';
import { DestinationSelect } from '../destination-select.js';
import { TextLink } from '../text-link.js';
import { MissingAccountsPanel } from './missing-accounts.js';

/** Accounts nobody chose a business for yet, each with the choice beside it. */
export function UndecidedAccounts({
  numbers,
  source,
}: {
  /** As the bank writes them, e.g. `600-100001`. */
  numbers: readonly string[];
  source: SourceConfig | undefined;
}): ReactElement {
  const { accounts, businesses } = useVaultData();
  return (
    <div className="space-y-2 text-sm">
      <p className="text-hc-fg-2">
        {numbers.length === 1
          ? 'This account is new here. Choose the business it goes to, or not to scrape it.'
          : 'These accounts are new here. Choose the business each one goes to, or not to scrape it.'}
      </p>
      {businesses?.length === 0 && (
        <p>
          There is no business to choose yet: add one in{' '}
          <TextLink href={screenHref('businesses')}>Businesses</TextLink>.
        </p>
      )}
      <ul className="divide-y divide-hc-line-subtle rounded-hc-md border border-hc-line-subtle">
        {numbers.map(number => {
          const account = findAccount(accounts, source, number);
          return (
            <li
              key={number}
              className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-3 py-2"
            >
              <span className="hc-code">{account ? accountName(account) : number}</span>
              {account ? (
                <DestinationSelect account={account} />
              ) : (
                <TextLink href={screenHref('sources')}>Choose in Sources</TextLink>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** A task that stopped before uploading, until its accounts are dealt with. */
export function PendingAccounts({
  state,
  source,
  onRecheck,
  onCancel,
}: {
  state: TaskState;
  source: SourceConfig | undefined;
  onRecheck: () => void;
  onCancel: () => void;
}): ReactElement {
  // Between "Check again" and the server's answer, which is a new state either way.
  const [checking, setChecking] = useState(false);
  useEffect(() => setChecking(false), [state]);

  return (
    <section aria-label="Waiting for accounts" className="space-y-4">
      {(state.pendingAccounts?.length ?? 0) > 0 && (
        <UndecidedAccounts numbers={state.pendingAccounts!} source={source} />
      )}
      {state.missingAccounts && <MissingAccountsPanel missing={state.missingAccounts} paused />}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          disabled={checking}
          onClick={() => {
            setChecking(true);
            onRecheck();
          }}
        >
          {checking ? 'Checking…' : 'Check again'}
        </Button>
        <Button size="sm" variant="outline" onClick={onCancel}>
          Stop this source
        </Button>
        <span className="text-sm text-hc-fg-3">Nothing of it is uploaded until then.</span>
      </div>
    </section>
  );
}
