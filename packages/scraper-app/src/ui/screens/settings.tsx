import { useState, type ReactElement } from 'react';
import { toast } from 'sonner';
import type { Settings as VaultSettings } from '../../server/vault.js';
import { FieldError, Skeleton, Switch } from '../components/accounter.js';
import { PageHead, SectionHead, SettingRow } from '../components/honeycomb.js';
import { LoadFailure } from '../components/load-failure.js';
import { SavedInput } from '../components/saved-input.js';
import { useVaultData } from '../contexts/vault-data.js';
import { errorMessage, saveSettings } from '../lib/api.js';

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

type Toggle = 'showBrowser' | 'concurrentScraping' | 'persistHistory';

/** Every setting saves itself; the vault file has it once the vault is saved. */
export function Settings(): ReactElement {
  const { settings, failed, apply } = useVaultData();
  const [monthsError, setMonthsError] = useState<string | null>(null);
  const [addressError, setAddressError] = useState<string | null>(null);

  async function save(patch: Partial<VaultSettings>) {
    try {
      apply({ settings: await saveSettings(patch) });
    } catch (error) {
      toast.error(errorMessage(error, 'Could not save the setting. Please try again.'));
    }
  }

  function saveMonths(typed: string) {
    const months = Number(typed);
    if (!Number.isInteger(months) || months < 1) {
      setMonthsError('Give a whole number of months.');
      return;
    }
    setMonthsError(null);
    if (months !== settings?.defaultDateRangeMonths) void save({ defaultDateRangeMonths: months });
  }

  function saveWebAddress(typed: string) {
    if (typed && !isHttpUrl(typed)) {
      setAddressError('Enter an address starting with http:// or https://');
      return;
    }
    // Cleared first, so going back to the saved address doesn't leave an earlier error showing.
    setAddressError(null);
    // An empty string clears the setting; leaving the key out would change nothing.
    if (typed !== (settings?.accounterWebUrl ?? '')) void save({ accounterWebUrl: typed });
  }

  const toggle = (name: Toggle) => (
    <Switch
      id={name}
      checked={settings?.[name] ?? false}
      aria-describedby={`${name}-description`}
      onCheckedChange={on => void save({ [name]: on })}
    />
  );

  return (
    <div className="space-y-8">
      <PageHead title="Settings">Kept in your vault, and used from the next run on.</PageHead>

      <LoadFailure what="the settings" />

      {!settings && !failed && (
        <div aria-busy="true" aria-label="Loading settings">
          <Skeleton className="h-64 rounded-hc-lg" />
        </div>
      )}

      {settings && (
        <>
          <section aria-label="Reading the banks">
            <SectionHead title="Reading the banks" />
            <SettingRow
              title="Show browser"
              description="Opens a window for each source, so you can watch what happens in it."
              htmlFor="showBrowser"
            >
              {toggle('showBrowser')}
            </SettingRow>
            <SettingRow
              title="Read different banks at the same time"
              description="Two sources of the same bank still go one after the other."
              htmlFor="concurrentScraping"
            >
              {toggle('concurrentScraping')}
            </SettingRow>
            <SettingRow
              title="Months to read"
              description="What the Run screen starts with. You can change it there for one run."
              htmlFor="defaultDateRangeMonths"
            >
              <div className="text-end">
                <SavedInput
                  id="defaultDateRangeMonths"
                  type="number"
                  min={1}
                  required
                  className="ms-auto w-20 bg-hc-surface text-center tabular-nums"
                  aria-describedby="defaultDateRangeMonths-description"
                  aria-invalid={monthsError ? true : undefined}
                  saved={String(settings.defaultDateRangeMonths)}
                  onCommit={saveMonths}
                />
                {monthsError && <FieldError className="mt-1.5">{monthsError}</FieldError>}
              </div>
            </SettingRow>
          </section>

          <section aria-label="Accounter">
            <SectionHead title="Accounter" />
            <SettingRow
              title="Web address"
              description="Where you open Accounter in the browser. With it, a run links to the charges it added and to the form for an account that is missing there."
              htmlFor="accounterWebUrl"
            >
              <div className="w-80 max-w-full">
                <SavedInput
                  id="accounterWebUrl"
                  type="url"
                  className="bg-hc-surface"
                  placeholder="http://localhost:3001"
                  aria-describedby="accounterWebUrl-description"
                  aria-invalid={addressError ? true : undefined}
                  saved={settings.accounterWebUrl ?? ''}
                  onCommit={saveWebAddress}
                />
                {addressError && <FieldError className="mt-1.5">{addressError}</FieldError>}
              </div>
            </SettingRow>
          </section>

          <section aria-label="Run history">
            <SectionHead title="Run history" />
            <SettingRow
              title="Keep the history in a file"
              description="When off, it is kept for this session only and nothing is written to disk."
              htmlFor="persistHistory"
            >
              {toggle('persistHistory')}
            </SettingRow>
            {settings.persistHistory && (
              <SettingRow
                title="History file"
                description="Where on this computer it is written."
                htmlFor="historyFilePath"
              >
                <SavedInput
                  id="historyFilePath"
                  required
                  className="hc-code w-80 max-w-full bg-hc-surface"
                  placeholder="/path/to/history.json"
                  aria-describedby="historyFilePath-description"
                  saved={settings.historyFilePath}
                  onCommit={historyFilePath => {
                    if (historyFilePath !== settings.historyFilePath) {
                      void save({ historyFilePath });
                    }
                  }}
                />
              </SettingRow>
            )}
          </section>
        </>
      )}
    </div>
  );
}
