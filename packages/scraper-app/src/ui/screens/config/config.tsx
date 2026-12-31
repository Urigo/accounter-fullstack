import { useState, type ReactElement } from 'react';
import { useVaultChanges } from '../../contexts/vault-context.js';
import { hasSectionChanges } from '../../lib/change-labels.js';
import { AccountsTab } from './accounts-tab.js';
import { BusinessesTab } from './businesses-tab.js';
import { SettingsTab } from './settings-tab.js';
import { SourcesTab } from './sources-tab.js';

export type ConfigSection = 'sources' | 'accounts' | 'businesses' | 'settings';
type TabId = ConfigSection;

const TABS: { id: TabId; label: string }[] = [
  { id: 'sources', label: 'Credentials' },
  { id: 'accounts', label: 'Accounts' },
  { id: 'businesses', label: 'Businesses' },
  { id: 'settings', label: 'Settings' },
];

const UNSAVED_DOT = {
  display: 'inline-block',
  width: 7,
  height: 7,
  marginLeft: 6,
  borderRadius: '50%',
  verticalAlign: 'middle',
  background: 'var(--unsaved, #b45309)',
} as const;

/** `initialSection` lets links elsewhere in the app open a specific section. */
export function Config({
  initialSection = 'sources',
}: { initialSection?: ConfigSection } = {}): ReactElement {
  const [active, setActive] = useState<TabId>(initialSection);
  const changes = useVaultChanges();

  return (
    <div>
      <nav
        role="tablist"
        style={{ display: 'flex', gap: 4, borderBottom: '2px solid #ddd', marginBottom: 20 }}
      >
        {TABS.map(t => (
          <button
            key={t.id}
            role="tab"
            aria-selected={active === t.id}
            onClick={() => setActive(t.id)}
            style={{
              padding: '8px 16px',
              border: 'none',
              background: 'none',
              cursor: 'pointer',
              borderBottom: active === t.id ? '2px solid #333' : '2px solid transparent',
              fontWeight: active === t.id ? 'bold' : 'normal',
              marginBottom: -2,
            }}
          >
            {t.label}
            {hasSectionChanges(changes, t.id) && (
              <span style={UNSAVED_DOT} aria-label="has unsaved changes" />
            )}
          </button>
        ))}
      </nav>

      <div role="tabpanel">
        {active === 'sources' && <SourcesTab />}
        {active === 'accounts' && (
          <AccountsTab onNavigateBusinesses={() => setActive('businesses')} />
        )}
        {active === 'businesses' && <BusinessesTab />}
        {active === 'settings' && <SettingsTab />}
      </div>
    </div>
  );
}
