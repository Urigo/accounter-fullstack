import type { SourceType } from '../../shared/source-types.js';
import type { VaultChangeItem, VaultChanges } from '../../shared/types.js';
import { SOURCE_LABELS } from './source-types.js';

const SETTING_LABELS: Record<string, string> = {
  showBrowser: 'Show browser',
  concurrentScraping: 'Read different banks at the same time',
  defaultDateRangeMonths: 'Months to read',
  persistHistory: 'Keep the history in a file',
  historyFilePath: 'History file',
  serverUrl: 'Accounter server address',
  accounterWebUrl: 'Accounter web address',
};

export const SECTION_LABELS: Record<VaultChangeItem['section'], string> = {
  sources: 'Sources',
  accounts: 'Accounts',
  businesses: 'Businesses',
  settings: 'Settings',
};

export const KIND_MARKS: Record<VaultChangeItem['kind'], string> = {
  added: '+',
  edited: '~',
  removed: '−',
};

const KIND_WORDS: Record<VaultChangeItem['kind'], string> = {
  added: 'added',
  edited: 'edited',
  removed: 'removed',
};

export function describeChange(item: VaultChangeItem): string {
  if (item.section === 'settings') return SETTING_LABELS[item.id] ?? item.id;
  const type = item.sourceType ? SOURCE_LABELS[item.sourceType as SourceType] : undefined;
  if (item.section === 'accounts') return `${type ? `${type} ` : ''}account ${item.label}`;
  return type ? `${type}: ${item.label}` : item.label;
}

export function describeKind(item: VaultChangeItem): string {
  return KIND_WORDS[item.kind];
}

/**
 * The part of the app a change was made in: the server's address is a setting that is edited
 * beside the businesses it serves.
 */
function placeOf({ section, id }: VaultChangeItem): VaultChangeItem['section'] {
  return section === 'settings' && id === 'serverUrl' ? 'businesses' : section;
}

export function groupChanges(
  changes: VaultChanges | null,
): { section: VaultChangeItem['section']; items: VaultChangeItem[] }[] {
  const order: VaultChangeItem['section'][] = ['sources', 'accounts', 'businesses', 'settings'];
  return order
    .map(section => ({
      section,
      items: changes?.items.filter(i => placeOf(i) === section) ?? [],
    }))
    .filter(g => g.items.length > 0);
}

/** The change kind recorded for a given source or account id, if any. */
export function changeFor(
  changes: VaultChanges | null,
  section: VaultChangeItem['section'],
  id: string,
): VaultChangeItem['kind'] | null {
  return changes?.items.find(i => i.section === section && i.id === id)?.kind ?? null;
}

export function hasSectionChanges(
  changes: VaultChanges | null,
  section: VaultChangeItem['section'],
): boolean {
  return !!changes?.items.some(i => placeOf(i) === section);
}
