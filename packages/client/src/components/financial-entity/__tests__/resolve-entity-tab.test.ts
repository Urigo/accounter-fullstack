import { describe, expect, it } from 'vitest';
import { resolveEntityTab } from '../resolve-entity-tab.js';

describe('resolveEntityTab', () => {
  const tabs = ['contact', 'ledger', 'balance'] as const;

  it('resolves an enabled tab to itself', () => {
    expect(resolveEntityTab('ledger', tabs, 'contact')).toBe('ledger');
  });

  it.each([null, '', 'admin'])('resolves %j to the default tab', requested => {
    expect(resolveEntityTab(requested, tabs, 'contact')).toBe('contact');
  });

  it('falls back to the first enabled tab when the default is disabled', () => {
    expect(resolveEntityTab('admin', ['ledger', 'balance'], 'contact')).toBe('ledger');
  });

  it('keeps the default when no tab is enabled', () => {
    expect(resolveEntityTab('ledger', [], 'contact')).toBe('contact');
  });
});
