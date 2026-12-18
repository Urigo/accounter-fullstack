import { describe, expect, it } from 'vitest';
import { ROUTES } from '../../../router/routes.js';
import { navigablePages } from '../command-palette-dialog.js';
import { sidelinks } from '../sidelinks.js';

describe('the Discussions page', () => {
  it('has an address, with the open issues as its default tab', () => {
    expect(ROUTES.CHARGES.DISCUSSIONS()).toBe('/charges/discussions');
    expect(ROUTES.CHARGES.DISCUSSIONS('open')).toBe('/charges/discussions');
    expect(ROUTES.CHARGES.DISCUSSIONS('all')).toBe('/charges/discussions?tab=all');
  });

  it('is in the sidebar under Charges', () => {
    const charges = sidelinks.find(link => link.title === 'Charges');

    expect(charges?.sub?.map(sub => sub.title)).toContain('Discussions');
    expect(charges?.sub?.find(sub => sub.title === 'Discussions')?.href).toBe(
      ROUTES.CHARGES.DISCUSSIONS(),
    );
  });

  it('is in the command palette, which lists the sidebar', () => {
    expect(navigablePages()).toContainEqual(
      expect.objectContaining({
        title: 'Discussions',
        group: 'Charges',
        href: ROUTES.CHARGES.DISCUSSIONS(),
      }),
    );
  });
});

describe('the Receipts to Issue page', () => {
  it('is in the sidebar under Documents, and so in the command palette', () => {
    const documents = sidelinks.find(link => link.title === 'Documents');

    expect(documents?.sub?.find(sub => sub.title === 'Receipts to Issue')?.href).toBe(
      ROUTES.DOCUMENTS.RECEIPTS_TO_ISSUE(),
    );
    expect(navigablePages()).toContainEqual(
      expect.objectContaining({
        title: 'Receipts to Issue',
        group: 'Documents',
        href: ROUTES.DOCUMENTS.RECEIPTS_TO_ISSUE(),
      }),
    );
  });
});
