import type { ReactElement } from 'react';
import { ExternalLink } from 'lucide-react';
import type { MissingAccount, MissingAccounts } from '../../../shared/ws-protocol.js';
import { useVaultData } from '../../contexts/vault-data.js';
import { buildAccountsTabUrl, buildCreateAccountUrl } from '../../lib/accounter-link.js';
import { screenHref } from '../../lib/screens.js';
import { Button } from '../accounter.js';
import { Banner } from '../honeycomb.js';
import { TextLink } from '../text-link.js';

function describe(account: MissingAccount): string {
  if (account.type === 'CREDIT_CARD') return `Card ending ${account.number}`;
  const parts = [`Bank account ${account.number}`];
  if (account.bankNumber !== null) parts.push(`bank ${account.bankNumber}`);
  if (account.branchNumber !== null) parts.push(`branch ${account.branchNumber}`);
  return parts.join(', ');
}

/** What to do in Accounter about an account that is there, but not with these bank details. */
function fixHint(account: MissingAccount): string | null {
  if (account.reason === 'NO_BANK_DETAILS') {
    return 'In Accounter without bank details: add its bank and branch there.';
  }
  if (account.reason === 'BANK_BRANCH_MISMATCH') {
    const setUpAs = (account.setUpAs ?? [])
      .map(d => `${d.bankNumber}-${d.branchNumber}`)
      .join(' or ');
    return `In Accounter under bank-branch ${setUpAs || 'other details'}: correct its bank details there.`;
  }
  return null;
}

function MissingAccountRow({
  account,
  businessId,
  accounterWebUrl,
}: {
  account: MissingAccount;
  businessId: string;
  accounterWebUrl: string | undefined;
}): ReactElement {
  const hint = fixHint(account);
  const url =
    accounterWebUrl &&
    (hint
      ? buildAccountsTabUrl(accounterWebUrl, businessId)
      : buildCreateAccountUrl(accounterWebUrl, businessId, account));
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
      <div>
        <p className="font-medium text-hc-fg">
          {describe(account)}
          {account.currencies.length > 0 && (
            <span className="font-normal text-hc-fg-2"> ({account.currencies.join(', ')})</span>
          )}
        </p>
        {hint && <p>{hint}</p>}
      </div>
      {url && (
        <Button asChild variant="outline" size="sm">
          <a href={url} target="_blank" rel="noopener noreferrer">
            {hint ? 'Open in Accounter' : 'Create in Accounter'}
            <ExternalLink aria-hidden="true" />
          </a>
        </Button>
      )}
    </li>
  );
}

/**
 * The accounts an upload was refused for, by business. One that Accounter doesn't have gets a link
 * that opens its "New Account" form filled in; one it has with other bank details gets a link to
 * the accounts tab, to correct them, since creating a second account would not help. Nothing is
 * changed from here: the user does it in Accounter.
 */
export function MissingAccountsPanel({
  missing,
  paused = false,
}: {
  missing: readonly MissingAccounts[];
  /** The task waits for these, rather than failed: it carries on after a check. */
  paused?: boolean;
}): ReactElement {
  const accounterWebUrl = useVaultData().settings?.accounterWebUrl;
  const accounts = missing.flatMap(business => business.accounts);
  const one = accounts.length === 1;
  const toCreate = accounts.some(a => a.reason === 'NOT_SET_UP');

  return (
    <Banner tone="warning" label="Accounts not set up in Accounter">
      <div className="space-y-4">
        {missing.map(({ businessId, businessName, accounts: own }) => (
          <div key={businessId} className="space-y-2">
            <p className="font-semibold text-hc-fg">
              {own.every(a => a.reason === 'NOT_SET_UP') ? 'Not set up in ' : 'To fix in '}
              {businessName ?? 'Accounter'}
            </p>
            <ul className="space-y-2">
              {own.map(account => (
                <MissingAccountRow
                  key={`${account.type}-${account.number}-${account.bankNumber}-${account.branchNumber}`}
                  account={account}
                  businessId={businessId}
                  accounterWebUrl={accounterWebUrl}
                />
              ))}
            </ul>
          </div>
        ))}

        <div className="space-y-1">
          {!accounterWebUrl && (
            <p>
              To open Accounter from here, set the address of its web app in{' '}
              <TextLink href={screenHref('settings')}>Settings</TextLink>. Or fix{' '}
              {one ? 'it' : 'them'} in Accounter by hand, with the {one ? 'number' : 'numbers'}{' '}
              above.
            </p>
          )}
          {toCreate && (
            <p>
              Give each currency a tax category when you create the account: the ledger needs one.
              If {one ? 'it belongs' : 'one belongs'} to another business, change where it goes in{' '}
              <TextLink href={screenHref('sources')}>Sources</TextLink>.
            </p>
          )}
          <p>
            {paused ? 'Then press Check again: the run carries on.' : 'Then run this source again.'}
          </p>
        </div>
      </div>
    </Banner>
  );
}
