import { beforeEach, describe, expect, it, vi } from 'vitest';
import taxCategoryQuery from '../__generated__/TaxCategoryQuery.graphql.js';
import { fetchCompleteAnswer } from '../fetch-complete-answer.js';
import { createTestEnvironment, type TestPayload } from '../testing-environment.js';

const { current } = vi.hoisted(() => ({ current: { environment: null as unknown } }));

vi.mock('../environment.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  getRelayEnvironment: () => current.environment,
}));

const CATEGORY = {
  __typename: 'TaxCategory',
  id: 'tc-1',
  name: 'Travel',
  createdAt: '2026-01-01T00:00:00Z',
  isActive: true,
  taxExcluded: false,
  revalueAtYearEnd: false,
  irsCode: null,
  ownerId: 'owner-1',
  sortCode: null,
  businesses: [],
};

const metadata: unknown[] = [];

function serve(payload: TestPayload): void {
  current.environment = createTestEnvironment((_name, _variables, cacheConfig) => {
    metadata.push(cacheConfig.metadata);
    return payload;
  });
}

const fetchIt = () => fetchCompleteAnswer(taxCategoryQuery, { taxCategoryId: 'tc-1' });

describe('fetchCompleteAnswer', () => {
  beforeEach(() => {
    metadata.length = 0;
  });

  it('gives the answer, and leaves reporting a failure to the caller', async () => {
    serve({ data: { financialEntity: CATEGORY } });
    await expect(fetchIt()).resolves.toMatchObject({ financialEntity: { name: 'Travel' } });
    expect(metadata).toEqual([expect.objectContaining({ quiet: true })]);
  });

  it('fails when only a part of the answer did, with the server’s message', async () => {
    serve({
      data: { financialEntity: { ...CATEGORY, sortCode: null } },
      errors: [
        { message: 'The sort code could not be read', path: ['financialEntity', 'sortCode'] },
      ],
    });
    await expect(fetchIt()).rejects.toThrow('The sort code could not be read');
  });
});
