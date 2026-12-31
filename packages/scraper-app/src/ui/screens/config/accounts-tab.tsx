import { useCallback, useEffect, useMemo, useState, type ReactElement } from 'react';
import type { BusinessSummary } from '../../../shared/types.js';
import { ChangePill } from '../../components/change-pill.js';
import { useVaultChanges } from '../../contexts/vault-context.js';
import { businessOfAccount, needsDecision } from '../../lib/account-destinations.js';
import {
  decideAccount,
  deleteAccount,
  fetchAccounts,
  type AccountDecision,
  type VaultAccount,
} from '../../lib/api.js';
import { changeFor } from '../../lib/change-labels.js';
import { useBusinesses } from '../../lib/use-businesses.js';
import { SOURCE_LABELS } from './source-types.js';

const UNDECIDED = '';
const IGNORE = 'ignore';

type AccountRowProps = {
  account: VaultAccount;
  businesses: BusinessSummary[];
  onDecide(id: string, decision: AccountDecision): void;
  onDelete(id: string): void;
};

function AccountRow({ account, businesses, onDecide, onDelete }: AccountRowProps): ReactElement {
  const changes = useVaultChanges();
  const label = account.branchNumber
    ? `${account.accountNumber} / branch ${account.branchNumber}`
    : account.accountNumber;
  const undecided = needsDecision(account, businesses);
  const destination =
    account.status === 'ignored' ? IGNORE : businessOfAccount(account, businesses)?.id;

  return (
    <li
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        padding: '8px 0',
        borderBottom: '1px solid #eee',
      }}
    >
      <span style={{ flex: 1, color: account.status === 'ignored' ? '#6b7280' : undefined }}>
        {label}
      </span>
      <ChangePill kind={changeFor(changes, 'accounts', account.id)} />
      <select
        aria-label={`Where ${label} goes`}
        value={destination ?? UNDECIDED}
        style={undecided ? { borderColor: '#b85c00' } : undefined}
        onChange={e => {
          const { value } = e.target;
          onDecide(
            account.id,
            value === IGNORE ? { status: 'ignored' } : { status: 'accepted', businessId: value },
          );
        }}
      >
        {undecided && (
          <option value={UNDECIDED} disabled>
            Choose where it goes…
          </option>
        )}
        {businesses.map(business => (
          <option key={business.id} value={business.id}>
            {business.name}
          </option>
        ))}
        <option value={IGNORE}>Ignore it</option>
      </select>
      <button
        type="button"
        aria-label={`Delete ${label}`}
        onClick={() => onDelete(account.id)}
        style={{
          color: '#c00',
          background: 'none',
          border: 'none',
          cursor: 'pointer',
          padding: '0 4px',
        }}
      >
        ✕
      </button>
    </li>
  );
}

type Section = { key: string; label: string; accounts: VaultAccount[] };

/** The accounts by the login they were found under; a login's cards and accounts are apart. */
function bySource(accounts: readonly VaultAccount[]): Section[] {
  const sections = new Map<string, Section>();
  for (const account of accounts) {
    const key = `${account.sourceType}:${account.sourceId}`;
    let section = sections.get(key);
    if (!section) {
      const label = `${SOURCE_LABELS[account.sourceType]} (${account.nickname ?? account.sourceId})`;
      section = { key, label, accounts: [] };
      sections.set(key, section);
    }
    section.accounts.push(account);
  }
  return [...sections.values()];
}

export function AccountsTab({
  onNavigateBusinesses,
}: { onNavigateBusinesses?: () => void } = {}): ReactElement {
  const [accounts, setAccounts] = useState<VaultAccount[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [undecidedOnly, setUndecidedOnly] = useState(false);
  const { businesses, failed } = useBusinesses();

  const load = useCallback(async () => {
    try {
      setAccounts(await fetchAccounts());
    } catch {
      setError('Failed to load accounts');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleDecide(id: string, decision: AccountDecision) {
    try {
      setAccounts(await decideAccount(id, decision));
    } catch {
      setError('Failed to update account');
    }
  }

  async function handleDelete(id: string) {
    try {
      setAccounts(await deleteAccount(id));
    } catch {
      setError('Failed to delete account');
    }
  }

  const undecided = useMemo(
    () => (businesses ? accounts.filter(a => needsDecision(a, businesses)) : []),
    [accounts, businesses],
  );
  const showUndecidedOnly = undecidedOnly && undecided.length > 0;
  const sections = useMemo(
    () => bySource(showUndecidedOnly ? undecided : accounts),
    [showUndecidedOnly, undecided, accounts],
  );

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 4 }}>
        <h2 style={{ margin: 0 }}>Accounts</h2>
        {undecided.length > 0 && (
          <button
            type="button"
            onClick={() => setUndecidedOnly(only => !only)}
            style={{ fontSize: '0.85em' }}
          >
            {showUndecidedOnly ? 'Show all' : `Show ${undecided.length} to decide`}
          </button>
        )}
      </div>
      <p className="muted small" style={{ margin: '0 0 12px' }}>
        Choose the business each account is uploaded to, or ignore it. The account also has to be
        set up in that business in Accounter.
      </p>

      {error && (
        <p role="alert" style={{ color: 'red' }}>
          {error}
        </p>
      )}
      {failed && !businesses && (
        <p role="alert" style={{ color: 'red' }}>
          Failed to load the businesses
        </p>
      )}

      {businesses?.length === 0 && accounts.length > 0 && (
        <p className="notice notice-amber">
          There is no business to send accounts to yet.{' '}
          {onNavigateBusinesses ? (
            <button type="button" className="btn-link" onClick={onNavigateBusinesses}>
              Add a business
            </button>
          ) : (
            'Add one in the Businesses tab.'
          )}
        </p>
      )}

      {accounts.length === 0 && (
        <p>No accounts discovered yet. Run a scrape to populate this list.</p>
      )}

      {businesses &&
        sections.map(section => (
          <section key={section.key} style={{ marginBottom: 20 }}>
            <h3 style={{ marginBottom: 6 }}>{section.label}</h3>
            <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
              {section.accounts.map(account => (
                <AccountRow
                  key={account.id}
                  account={account}
                  businesses={businesses}
                  onDecide={(id, decision) => void handleDecide(id, decision)}
                  onDelete={id => void handleDelete(id)}
                />
              ))}
            </ul>
          </section>
        ))}
    </div>
  );
}
