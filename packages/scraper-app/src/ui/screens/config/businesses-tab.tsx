import { useEffect, useRef, useState, type FormEvent, type ReactElement } from 'react';
import type { BusinessSummary } from '../../../shared/types.js';
import { ChangePill } from '../../components/change-pill.js';
import { useVaultChanges } from '../../contexts/vault-context.js';
import {
  addBusiness,
  ApiError,
  checkBusiness,
  errorMessage,
  loadSettings,
  NAME_NEEDED,
  removeBusiness,
  saveSettings,
  updateBusiness,
  type BusinessCheck,
} from '../../lib/api.js';
import { changeFor } from '../../lib/change-labels.js';
import { useBusinesses } from '../../lib/use-businesses.js';

function ServerAddress({ onSave }: { onSave: (saving: Promise<unknown>) => void }): ReactElement {
  const [address, setAddress] = useState('');
  const [saved, setSaved] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    loadSettings()
      .then(({ serverUrl = '' }) => {
        setAddress(serverUrl);
        setSaved(serverUrl);
      })
      .catch(() => setError('Failed to load the address'));
  }, []);

  async function save() {
    const serverUrl = address.trim();
    if (serverUrl === saved) return;
    setError(null);
    try {
      await saveSettings({ serverUrl });
      setSaved(serverUrl);
    } catch {
      setError('Failed to save the address');
    }
  }

  return (
    <div className="field" style={{ maxWidth: 420 }}>
      <label htmlFor="server-url">Accounter server address</label>
      <input
        id="server-url"
        className="input"
        type="url"
        value={address}
        onChange={e => setAddress(e.target.value)}
        onBlur={() => onSave(save())}
        placeholder="http://localhost:4000/graphql"
      />
      <span className="field-hint">The GraphQL endpoint, including its path.</span>
      {error && (
        <p role="alert" className="field-error">
          {error}
        </p>
      )}
    </div>
  );
}

function BusinessRow({ business }: { business: BusinessSummary }): ReactElement {
  const changes = useVaultChanges();
  const [open, setOpen] = useState<'replace-key' | 'remove' | null>(null);
  const [apiKey, setApiKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [check, setCheck] = useState<BusinessCheck | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(action: () => Promise<void>, fallback: string) {
    setBusy(true);
    setError(null);
    setCheck(null);
    try {
      await action();
    } catch (e) {
      setError(errorMessage(e, fallback));
    } finally {
      setBusy(false);
    }
  }

  const handleCheck = () =>
    run(async () => setCheck(await checkBusiness(business.id)), 'Could not check the API key.');

  function handleReplace(e: FormEvent) {
    e.preventDefault();
    void run(async () => {
      await updateBusiness(business.id, { apiKey });
      setApiKey('');
      setOpen(null);
    }, 'Could not replace the API key.');
  }

  // The row goes away once the list is read again.
  const handleRemove = () =>
    run(async () => {
      await removeBusiness(business.id);
    }, 'Could not remove the business.');

  return (
    <li style={{ padding: '10px 0', borderBottom: '1px solid var(--border)' }}>
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <span style={{ flex: 1, minWidth: 180 }}>
          <strong>{business.name}</strong>{' '}
          <span className="muted small">API key ending {business.keyHint}</span>
        </span>
        <ChangePill kind={changeFor(changes, 'businesses', business.id)} />
        <button
          type="button"
          className="btn"
          disabled={busy}
          onClick={() => void handleCheck()}
          aria-label={`Check ${business.name}`}
        >
          Check
        </button>
        <button
          type="button"
          className="btn"
          disabled={busy}
          onClick={() => setOpen(o => (o === 'replace-key' ? null : 'replace-key'))}
          aria-label={`Replace the API key of ${business.name}`}
        >
          Replace key
        </button>
        <button
          type="button"
          className="btn"
          disabled={busy}
          onClick={() => setOpen(o => (o === 'remove' ? null : 'remove'))}
          aria-label={`Remove ${business.name}`}
        >
          Remove
        </button>
      </div>

      {check && (
        <p
          role="status"
          className={check.ok ? 'small' : 'field-error'}
          style={{ margin: '6px 0 0' }}
        >
          {check.ok ? `Connected (${check.latencyMs} ms)` : check.error}
        </p>
      )}

      {open === 'replace-key' && (
        <form className="row" style={{ marginTop: 8 }} onSubmit={handleReplace}>
          <input
            className="input"
            type="password"
            autoComplete="off"
            aria-label={`New API key of ${business.name}`}
            value={apiKey}
            onChange={e => setApiKey(e.target.value)}
            autoFocus
          />
          <button type="submit" className="btn btn-primary" disabled={busy || !apiKey.trim()}>
            {busy ? 'Checking…' : 'Save key'}
          </button>
        </form>
      )}

      {open === 'remove' && (
        <div className="row" style={{ marginTop: 8, flexWrap: 'wrap' }}>
          <span>
            Remove {business.name}? Its API key is deleted from the vault, and its accounts wait
            until you choose where they go.
          </span>
          <button type="button" className="btn" disabled={busy} onClick={() => void handleRemove()}>
            Remove business
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => setOpen(null)}>
            Cancel
          </button>
        </div>
      )}

      {error && (
        <p role="alert" className="field-error" style={{ margin: '6px 0 0' }}>
          {error}
        </p>
      )}
    </li>
  );
}

function AddBusiness({ addressSaved }: { addressSaved: () => Promise<unknown> }): ReactElement {
  const [apiKey, setApiKey] = useState('');
  const [name, setName] = useState('');
  const [askName, setAskName] = useState(false);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setAdding(true);
    setError(null);
    try {
      // The key is checked against the address, which may have been typed just before this.
      await addressSaved();
      await addBusiness({ apiKey, ...(askName && { name }) });
      setApiKey('');
      setName('');
      setAskName(false);
    } catch (err) {
      if (err instanceof ApiError && err.message === NAME_NEEDED) setAskName(true);
      else setError(errorMessage(err, 'Could not add the business. Please try again.'));
    } finally {
      setAdding(false);
    }
  }

  return (
    <form className="stack" style={{ maxWidth: 420 }} onSubmit={e => void handleSubmit(e)}>
      <div className="field">
        <label htmlFor="business-api-key">API key of the business to add</label>
        <input
          id="business-api-key"
          className="input"
          type="password"
          autoComplete="off"
          value={apiKey}
          onChange={e => setApiKey(e.target.value)}
        />
        <span className="field-hint">
          Create it in Accounter, in that business, under Access Management → API Keys.
        </span>
      </div>
      {askName && (
        <div className="field">
          <label htmlFor="business-name">Name</label>
          <input
            id="business-name"
            className="input"
            value={name}
            onChange={e => setName(e.target.value)}
            autoFocus
          />
          <span className="field-hint">
            Accounter accepts this key but didn’t say what its business is called.
          </span>
        </div>
      )}
      {error && (
        <p role="alert" className="field-error">
          {error}
        </p>
      )}
      <div>
        <button
          type="submit"
          className="btn btn-primary"
          disabled={adding || !apiKey.trim() || (askName && !name.trim())}
        >
          {adding ? 'Checking the key…' : 'Add business'}
        </button>
      </div>
    </form>
  );
}

/** Where scraped accounts are uploaded to: the Accounter server, and an API key per business. */
export function BusinessesTab(): ReactElement {
  const { businesses, failed } = useBusinesses();
  const addressSaving = useRef<Promise<unknown>>(Promise.resolve());

  return (
    <div className="stack" style={{ gap: 24 }}>
      <ServerAddress
        onSave={saving => {
          addressSaving.current = saving;
        }}
      />

      <div>
        <h2 style={{ margin: '0 0 4px' }}>Businesses</h2>
        <p className="muted small" style={{ margin: 0 }}>
          The Accounter businesses accounts are uploaded to. Choose which one each account goes to
          in the Accounts tab.
        </p>
        {failed && !businesses && <p role="alert">Failed to load the businesses</p>}
        {businesses?.length === 0 && <p>No businesses yet. Add the first one below.</p>}
        <ul style={{ listStyle: 'none', padding: 0, margin: '8px 0 0' }}>
          {businesses?.map(business => (
            <BusinessRow key={business.id} business={business} />
          ))}
        </ul>
      </div>

      <AddBusiness addressSaved={() => addressSaving.current} />
    </div>
  );
}
