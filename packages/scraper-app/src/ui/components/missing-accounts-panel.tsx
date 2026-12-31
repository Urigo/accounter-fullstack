import type { ReactElement } from 'react';
import { ExternalLink, RotateCw } from 'lucide-react';
import type { MissingAccount, MissingAccounts } from '../../shared/ws-protocol.js';
import { buildAccountsTabUrl, buildCreateAccountUrl } from '../lib/accounter-link.js';

type Props = {
  /** By business: a source's accounts can go to several. */
  missing: MissingAccounts[];
  /** The Accounter web app's address from the settings; without it there is nothing to link to. */
  accounterWebUrl?: string;
  onNavigateAccounts?: () => void;
  onNavigateSettings?: () => void;
  onRerun?: () => void;
  rerunDisabled?: boolean;
  /** The task is paused waiting for these, rather than failed: it carries on after a check. */
  paused?: boolean;
};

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

const linkStyle = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 4,
  textDecoration: 'none',
} as const;

/** The refused accounts of one business, each with a link to the page that fixes it. */
function MissingInBusiness({
  missing,
  accounterWebUrl,
}: {
  missing: MissingAccounts;
  accounterWebUrl: string | undefined;
}): ReactElement {
  const where = missing.businessName ?? 'Accounter';
  const accountsTabUrl = accounterWebUrl
    ? buildAccountsTabUrl(accounterWebUrl, missing.businessId)
    : null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <strong>
        {missing.accounts.every(a => a.reason === 'NOT_SET_UP')
          ? `Not set up in ${where}`
          : `To fix in ${where}`}
      </strong>
      <ul style={{ margin: 0, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 6 }}>
        {missing.accounts.map(account => {
          const hint = fixHint(account);
          let url: string | null = null;
          if (accounterWebUrl) {
            url = hint
              ? accountsTabUrl
              : buildCreateAccountUrl(accounterWebUrl, missing.businessId, account);
          }
          return (
            <li
              key={`${account.type}-${account.number}-${account.bankNumber}-${account.branchNumber}`}
            >
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                <span>
                  {describe(account)}
                  {account.currencies.length > 0 && (
                    <span className="muted"> ({account.currencies.join(', ')})</span>
                  )}
                </span>
                {url && (
                  <a
                    className="btn"
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={linkStyle}
                  >
                    {hint ? 'Open in Accounter' : 'Create in Accounter'}
                    <ExternalLink size={14} aria-hidden="true" />
                  </a>
                )}
              </div>
              {hint && <p style={{ margin: '2px 0 0' }}>{hint}</p>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/**
 * The accounts an upload was refused for. One that Accounter doesn't have gets a link that opens
 * its "New Account" form filled in; one it has with other bank details gets a link to the
 * accounts tab, to correct them, since creating a second account would not help. Nothing is
 * changed from here: the user does it in Accounter.
 */
export function MissingAccountsPanel({
  missing,
  accounterWebUrl,
  onNavigateAccounts,
  onNavigateSettings,
  onRerun,
  rerunDisabled,
  paused,
}: Props): ReactElement {
  const accounts = missing.flatMap(business => business.accounts);
  const one = accounts.length === 1;
  const toCreate = accounts.some(a => a.reason === 'NOT_SET_UP');

  return (
    <section
      aria-label="Accounts not set up in Accounter"
      className="notice notice-amber"
      style={{ margin: '4px 0 0', display: 'flex', flexDirection: 'column', gap: 8 }}
    >
      {missing.map(business => (
        <MissingInBusiness
          key={business.businessId}
          missing={business}
          accounterWebUrl={accounterWebUrl}
        />
      ))}

      {!accounterWebUrl && (
        <p style={{ margin: 0 }}>
          To open Accounter from here, set the Accounter web app address in{' '}
          {onNavigateSettings ? (
            <button type="button" className="btn-link" onClick={onNavigateSettings}>
              Settings
            </button>
          ) : (
            'Settings'
          )}
          . Or fix {one ? 'it' : 'them'} in Accounter by hand, with the number
          {one ? '' : 's'} above.
        </p>
      )}

      {toCreate && (
        <p style={{ margin: 0 }}>
          If {one ? 'it belongs' : 'one belongs'} to another business, change where it goes in{' '}
          {onNavigateAccounts ? (
            <button type="button" className="btn-link" onClick={onNavigateAccounts}>
              Accounts
            </button>
          ) : (
            'Accounts'
          )}
          .
        </p>
      )}

      <p style={{ margin: 0 }}>
        {toCreate &&
          'Give each currency a tax category when you create the account: the ledger needs one. '}
        {paused ? 'Then click Check again: the scrape carries on.' : 'Then run this source again.'}
      </p>

      {onRerun && (
        <div>
          <button
            type="button"
            className="btn"
            onClick={onRerun}
            disabled={rerunDisabled}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
          >
            <RotateCw size={14} aria-hidden="true" />
            Run this source again
          </button>
        </div>
      )}
    </section>
  );
}
