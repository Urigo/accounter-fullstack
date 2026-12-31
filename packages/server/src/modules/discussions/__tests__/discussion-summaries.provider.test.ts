import { describe, expect, it, vi } from 'vitest';
import type { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { DiscussionsProvider } from '../providers/discussions.provider.js';

/**
 * The markers of a page of charges, documents or transactions are read with one query per kind of
 * item, however many rows the page has (design §9).
 */

const ID_1 = '01900000-0000-7000-8000-000000000001';
const ID_2 = '01900000-0000-7000-8000-000000000002';
const ID_3 = '01900000-0000-7000-8000-000000000003';

function providerReturning(rows: Array<Record<string, unknown>>) {
  const query = vi.fn().mockResolvedValue({ rows, rowCount: rows.length });
  const provider = new DiscussionsProvider({ query } as unknown as TenantAwareDBClient);
  return { provider, query };
}

describe('discussion summaries: one query per page', () => {
  it.each([
    ['charges', 'getDiscussionSummaryByChargeIdLoader', 'charge_id'],
    ['documents', 'getDiscussionSummaryByDocumentIdLoader', 'document_id'],
    ['transactions', 'getDiscussionSummaryByTransactionIdLoader', 'transaction_id'],
  ] as const)('reads the summaries of several %s at once', async (_, loader, column) => {
    const { provider, query } = providerReturning([
      { [column]: ID_1, total: 3, open_issues: 1 },
      { [column]: ID_3, total: 2, open_issues: 0 },
    ]);

    const summaries = await Promise.all([
      provider[loader].load(ID_1),
      provider[loader].load(ID_2),
      provider[loader].load(ID_3),
    ]);

    expect(query).toHaveBeenCalledTimes(1);
    expect(query.mock.calls[0]![1]).toContainEqual([ID_1, ID_2, ID_3]);
    // an item with no discussions has a summary of zeros, not none
    expect(summaries).toEqual([
      { total: 3, open: 1 },
      { total: 0, open: 0 },
      { total: 2, open: 0 },
    ]);
  });
});
