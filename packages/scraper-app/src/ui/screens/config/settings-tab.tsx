import { useEffect, useState, type ChangeEvent, type ReactElement } from 'react';
import type { Settings } from '../../../server/vault.js';
import { loadSettings, saveSettings } from '../../lib/api.js';

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

export function SettingsTab(): ReactElement {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [urlError, setUrlError] = useState<string | null>(null);

  useEffect(() => {
    loadSettings()
      .then(s => setSettings(s))
      .catch(() => setError('Failed to load settings'));
  }, []);

  async function autoSave(patch: Partial<Settings>) {
    try {
      const updated = await saveSettings(patch);
      setSettings(updated);
    } catch {
      setError('Failed to save settings');
    }
  }

  function handleToggle(
    key: 'showBrowser' | 'fetchBankOfIsraelRates' | 'concurrentScraping' | 'persistHistory',
  ) {
    return (e: ChangeEvent<HTMLInputElement>) => {
      const value = e.target.checked;
      setSettings(s => (s ? { ...s, [key]: value } : s));
      void autoSave({ [key]: value });
    };
  }

  function handleNumberBlur(e: ChangeEvent<HTMLInputElement>) {
    const parsed = e.target.value ? parseInt(e.target.value, 10) : undefined;
    if (parsed !== undefined && Number.isNaN(parsed)) return;
    // Fall back to current value when field is cleared; server default takes over on next load
    const value = parsed ?? settings?.defaultDateRangeMonths ?? 3;
    setSettings(s => (s ? { ...s, defaultDateRangeMonths: value } : s));
    void autoSave({ defaultDateRangeMonths: parsed });
  }

  function handleTextBlur(key: 'historyFilePath') {
    return (e: ChangeEvent<HTMLInputElement>) => {
      const value = e.target.value || settings?.[key] || './history.json';
      setSettings(s => (s ? { ...s, [key]: value } : s));
      void autoSave({ [key]: e.target.value || undefined });
    };
  }

  function handleAccounterWebUrlBlur(e: ChangeEvent<HTMLInputElement>) {
    const value = e.target.value.trim();
    if (value && !isHttpUrl(value)) {
      setUrlError('Enter an address starting with http:// or https://');
      return;
    }
    // Cleared first, so going back to the saved value doesn't leave an earlier error showing.
    setUrlError(null);
    if (value === (settings?.accounterWebUrl ?? '')) return;
    // An empty string clears the setting; leaving the key out would change nothing.
    void autoSave({ accounterWebUrl: value });
  }

  if (!settings) return <p>{error ?? 'Loading…'}</p>;

  return (
    <div>
      <h2>Settings</h2>

      {error && (
        <p role="alert" style={{ color: 'red' }}>
          {error}
        </p>
      )}

      <fieldset style={{ border: 'none', padding: 0, margin: 0 }}>
        <legend style={{ fontWeight: 'bold', marginBottom: 12 }}>Scraper options</legend>

        <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
          <input
            id="showBrowser"
            type="checkbox"
            checked={settings.showBrowser}
            onChange={handleToggle('showBrowser')}
          />
          Show browser during scraping
        </label>

        <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
          <input
            id="fetchBankOfIsraelRates"
            type="checkbox"
            checked={settings.fetchBankOfIsraelRates}
            onChange={handleToggle('fetchBankOfIsraelRates')}
          />
          Fetch Bank of Israel exchange rates
        </label>

        <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
          <input
            id="concurrentScraping"
            type="checkbox"
            checked={settings.concurrentScraping}
            onChange={handleToggle('concurrentScraping')}
          />
          Scrape sources concurrently
        </label>

        <div style={{ marginBottom: 10 }}>
          <label htmlFor="defaultDateRangeMonths" style={{ display: 'block', marginBottom: 4 }}>
            Default date range (months)
          </label>
          <input
            id="defaultDateRangeMonths"
            type="number"
            min={1}
            defaultValue={settings.defaultDateRangeMonths ?? ''}
            onBlur={handleNumberBlur}
            style={{ padding: '4px 8px', width: 80 }}
            placeholder="e.g. 6"
          />
        </div>
      </fieldset>

      <fieldset style={{ border: 'none', padding: 0, margin: '20px 0 0' }}>
        <legend style={{ fontWeight: 'bold', marginBottom: 12 }}>Accounter</legend>

        <div style={{ marginBottom: 10 }}>
          <label htmlFor="accounterWebUrl" style={{ display: 'block', marginBottom: 4 }}>
            Accounter web app address
          </label>
          <input
            id="accounterWebUrl"
            type="url"
            defaultValue={settings.accounterWebUrl ?? ''}
            onBlur={handleAccounterWebUrlBlur}
            aria-invalid={urlError ? true : undefined}
            aria-describedby="accounterWebUrl-hint"
            style={{ padding: '4px 8px', width: '100%', maxWidth: 400 }}
            placeholder="http://localhost:3001"
          />
          {urlError && (
            <p role="alert" style={{ margin: '4px 0 0', color: 'red', fontSize: '0.85em' }}>
              {urlError}
            </p>
          )}
          <p
            id="accounterWebUrl-hint"
            style={{ margin: '4px 0 0', fontSize: '0.85em', color: '#6b7280' }}
          >
            Where you open Accounter in the browser. Used to create an account Accounter
            doesn&apos;t have yet, straight from a failed upload.
          </p>
        </div>
      </fieldset>

      <fieldset style={{ border: 'none', padding: 0, margin: '20px 0 0' }}>
        <legend style={{ fontWeight: 'bold', marginBottom: 12 }}>Run history</legend>

        <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
          <input
            id="persistHistory"
            type="checkbox"
            checked={settings.persistHistory}
            onChange={handleToggle('persistHistory')}
          />
          Save run history to a file
        </label>
        <p style={{ margin: '0 0 10px 24px', fontSize: '0.85em', color: '#6b7280' }}>
          When off, history is kept for this session only and nothing is written to disk.
        </p>

        {settings.persistHistory && (
          <div style={{ marginBottom: 10, marginLeft: 24 }}>
            <label htmlFor="historyFilePath" style={{ display: 'block', marginBottom: 4 }}>
              History file path
            </label>
            <input
              id="historyFilePath"
              type="text"
              defaultValue={settings.historyFilePath ?? ''}
              onBlur={handleTextBlur('historyFilePath')}
              style={{ padding: '4px 8px', width: '100%', maxWidth: 400 }}
              placeholder="/path/to/history.json"
            />
          </div>
        )}
      </fieldset>
    </div>
  );
}
