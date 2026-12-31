// @vitest-environment happy-dom

import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clickOn } from '../../../test-utils/forms.js';
import { renderWithRouter } from '../../../test-utils/render-with-router.js';
import { NetSuiteBankFeed } from '../netsuite-bank-feed/index.js';

const { queryMock, downloadBankStatement } = vi.hoisted(() => ({
  queryMock: vi.fn(),
  downloadBankStatement: vi.fn(async () => {}),
}));

vi.mock('../../../relay/section-query.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  useSectionQuery: (await import('../../../relay/testing.js')).mockedSectionQuery(queryMock),
}));
vi.mock('../../../relay/relay-provider.js', () => ({
  RelayProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('../../../hooks/use-workspace-features.js', () => ({
  useWorkspaceFeatures: () => ({ features: { netSuite: true }, loaded: true }),
}));
vi.mock('../../../hooks/use-download-bank-statement.js', () => ({
  useDownloadBankStatement: () => ({ downloadingKey: null, downloadBankStatement }),
}));

const bank = {
  id: '123456-ILS',
  accountMappingKey: '123456-ILS',
  displayName: 'Main 100-123456 ILS',
  accountType: 'BANK',
  currency: 'ILS',
  groupName: 'Bank Hapoalim',
  lastUpdated: '2026-12-17T08:30:00',
  reads: [
    { netSuiteAccountId: '1234567', lastReadAt: '2026-12-18T13:39:00.000Z' },
    { netSuiteAccountId: '1234567_SB1', lastReadAt: '2026-11-20T13:39:00.000Z' },
  ],
};
const card = {
  ...bank,
  id: 'card-1234-ILS',
  accountMappingKey: 'card-1234-ILS',
  displayName: 'Cal 1234 ILS',
  accountType: 'CREDIT_CARD',
  groupName: 'Cal',
  reads: [],
};

function show(accounts: Array<typeof bank>): HTMLElement {
  queryMock.mockReturnValue([{ data: { netSuiteBankFeedAccounts: accounts }, fetching: false }]);
  return renderWithRouter(<NetSuiteBankFeed />, { initialEntries: ['/netsuite/bank-feed'] })
    .container;
}

describe('the bank feed', () => {
  beforeEach(() => vi.clearAllMocks());

  it('says which accounts each NetSuite account reads by itself', () => {
    const container = show([bank, card]);
    const cells = [...container.querySelectorAll('tbody tr td:nth-child(6)')].map(
      ({ textContent }) => textContent,
    );
    // the sandbox read it last in November, and production in December
    expect(cells).toEqual([expect.stringMatching(/18.* 1234567.*20.* 1234567_SB1$/), 'Never']);
  });

  it('downloads the lines of an account for the dates above', () => {
    clickOn(show([card]), 'Download CSV');
    expect(downloadBankStatement).toHaveBeenCalledExactlyOnceWith({
      accountMappingKey: 'card-1234-ILS',
      fromDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      toDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    });
  });
});
