import type { ReactElement } from 'react';
import { ExternalLink, RotateCw } from 'lucide-react';
import type { MissingAccount, MissingAccounts } from '../../shared/ws-protocol.js';
import { buildCreateAccountUrl } from '../lib/accounter-link.js';

type Props = {
  missing: MissingAccounts;
  /** The Accounter web app's address from the settings; without it there is nothing to link to. */
  accounterWebUrl?: string;
  onNavigateSettings?: () => void;
  onRerun?: () => void;
  rerunDisabled?: boolean;
};

function describe(account: MissingAccount): string {
  if (account.type === 'CREDIT_CARD') return `Card ending ${account.number}`;
  const parts = [`Bank account ${account.number}`];
  if (account.bankNumber !== null) parts.push(`bank ${account.bankNumber}`);
  if (account.branchNumber !== null) parts.push(`branch ${account.branchNumber}`);
  return parts.join(', ');
}

/**
 * The accounts an upload was refused for because Accounter doesn't have them yet, each with a
 * link that opens Accounter's "New Account" form filled in. Nothing is created from here: the user
 * reviews and submits that form, then runs the source again.
 */
export function MissingAccountsPanel({
  missing,
  accounterWebUrl,
  onNavigateSettings,
  onRerun,
  rerunDisabled,
}: Props): ReactElement {
  return (
    <section
      aria-label="Accounts not set up in Accounter"
      className="notice notice-amber"
      style={{ margin: '4px 0 0', display: 'flex', flexDirection: 'column', gap: 8 }}
    >
      <strong>Not set up in Accounter</strong>
      <ul style={{ margin: 0, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 6 }}>
        {missing.accounts.map(account => {
          const url = accounterWebUrl
            ? buildCreateAccountUrl(accounterWebUrl, missing.businessId, account)
            : null;
          return (
            <li key={`${account.type}-${account.number}`}>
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
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                      textDecoration: 'none',
                    }}
                  >
                    Create in Accounter
                    <ExternalLink size={14} aria-hidden="true" />
                  </a>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      {!accounterWebUrl && (
        <p style={{ margin: 0 }}>
          To create {missing.accounts.length === 1 ? 'it' : 'them'} from here, set the Accounter web
          app address in{' '}
          {onNavigateSettings ? (
            <button type="button" className="btn-link" onClick={onNavigateSettings}>
              Settings
            </button>
          ) : (
            'Settings'
          )}
          . Or add {missing.accounts.length === 1 ? 'it' : 'them'} in Accounter by hand, with the
          number{missing.accounts.length === 1 ? '' : 's'} above.
        </p>
      )}

      <p style={{ margin: 0 }}>
        Give each currency a tax category when you create the account: the ledger needs one. Then
        run this source again.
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
