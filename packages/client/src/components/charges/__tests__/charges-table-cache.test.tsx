// @vitest-environment happy-dom

import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { Client, fetchExchange, Provider, useQuery } from 'urql';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AllChargesDocument } from '../../../gql/graphql.js';
import { chargesCacheExchange } from '../../../providers/urql-cache.js';
import { ChargesTable } from '../charges-table.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// The charges table fed by the All Charges query, on a client with the cache: what an edit in a
// row costs in requests, and that the row shows it. `charges-table-refetch.test.tsx` covers a
// table whose list is not cached.

function makeCharge(overrides: Record<string, unknown> = {}) {
  return {
    id: 'charge-1',
    __typename: 'CommonCharge',
    minEventDate: '2024-01-01',
    minDebitDate: null,
    minDocumentsDate: null,
    maxDebitDate: null,
    maxEventDate: '2024-01-01',
    maxDocumentsDate: null,
    totalAmount: { __typename: 'FinancialAmount', raw: -100, currency: 'ILS' },
    vat: { __typename: 'FinancialAmount', raw: -15 },
    counterparty: { __typename: 'LtdFinancialEntity', name: 'Acme', id: 'business-1' },
    userDescription: 'Rent',
    tags: [] as unknown[],
    taxCategory: { __typename: 'TaxCategory', id: 'tax-1', name: 'Expenses' },
    metadata: {
      __typename: 'ChargeMetadata',
      transactionsCount: 1,
      documentsCount: 1,
      ledgerCount: 0,
      miscExpensesCount: 0,
      depreciationRecordsCount: 0,
    },
    accountantApproval: 'UNAPPROVED',
    validationData: { __typename: 'ValidationData', missingInfo: ['TAGS'] },
    ...overrides,
  };
}

const SUGGESTED_TAG = { __typename: 'Tag', id: 'tag-9', name: 'Suggested tag', namePath: null };

const LIST_VARIABLES = { page: 0, limit: 100, filters: {} };

/** A client with the cache in front of a scripted `fetch` that records the operations sent. */
function makeClient(operations: string[], responses: Record<string, () => unknown>): Client {
  const scriptedFetch = (async (_url: string, init: RequestInit) => {
    const { operationName } = JSON.parse(String(init.body)) as { operationName: string };
    operations.push(operationName);
    const payload = JSON.stringify({ data: responses[operationName]?.() });
    return {
      status: 200,
      ok: true,
      headers: new Headers({ 'Content-Type': 'application/json' }),
      text: async () => payload,
      json: async () => JSON.parse(payload),
    } as unknown as Response;
  }) as unknown as typeof fetch;
  return new Client({
    url: 'http://localhost/graphql',
    exchanges: [chargesCacheExchange(), fetchExchange],
    fetch: scriptedFetch,
    preferGetMethod: false,
  });
}

/** A charge as a list holds it once loaded: the row, with the parts that arrive later. */
function listed(overrides: Record<string, unknown> = {}) {
  return {
    ...makeCharge(overrides),
    metadata: { ...makeCharge().metadata, invalidLedger: 'VALID' },
    missingInfoSuggestions: { __typename: 'ChargeSuggestions', description: null, tags: [] },
  };
}

function ListScreen(): ReactElement {
  const [{ data }] = useQuery({
    query: AllChargesDocument,
    variables: LIST_VARIABLES,
    requestPolicy: 'network-only',
  });
  return <ChargesTable data={data?.allCharges.nodes} cached />;
}

describe('charges table on the cached All Charges list', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  async function flush(times = 6): Promise<void> {
    for (let i = 0; i < times; i++) {
      await act(async () => {
        await new Promise(resolve => setTimeout(resolve, 10));
      });
    }
  }

  it('shows accepted tags from the save itself, with no refetch of the row', async () => {
    const operations: string[] = [];
    const responses: Record<string, () => unknown> = {
      AllCharges: () => ({
        allCharges: {
          __typename: 'PaginatedCharges',
          nodes: [
            {
              ...makeCharge(),
              metadata: { ...makeCharge().metadata, invalidLedger: 'VALID' },
              missingInfoSuggestions: {
                __typename: 'ChargeSuggestions',
                description: null,
                tags: [SUGGESTED_TAG],
              },
            },
          ],
          pageInfo: { __typename: 'PageInfo', totalPages: 1 },
        },
      }),
      UpdateCharge: () => ({
        updateCharge: {
          __typename: 'UpdateChargeSuccessfulResult',
          charge: makeCharge({
            tags: [SUGGESTED_TAG],
            validationData: { __typename: 'ValidationData', missingInfo: [] },
          }),
        },
      }),
      SimilarCharges: () => ({ similarCharges: [] }),
      AllTags: () => ({ allTags: [] }),
    };
    const client = makeClient(operations, responses);

    await act(async () => {
      root.render(
        <MemoryRouter>
          <Provider value={client}>
            <ListScreen />
          </Provider>
        </MemoryRouter>,
      );
    });
    await flush();

    // The green "confirm suggestion" button next to the missing tags.
    const confirm = container.querySelector<HTMLElement>('button.text-green-500');
    expect(confirm).not.toBeNull();
    await act(async () => {
      confirm!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await flush();

    expect(container.textContent).toContain('Suggested tag');
    // Accepted, so no longer offered.
    expect(container.querySelector('button.text-green-500')).toBeNull();
    // Besides the lookups around the table: the tag list its batch menu loads, and the
    // similar-charges dialog a save opens.
    const lookups = ['AllTags', 'SimilarCharges'];
    expect(operations.filter(name => !lookups.includes(name))).toEqual([
      'AllCharges',
      'UpdateCharge',
    ]);
  });

  it('keeps a deleted charge out of the table when another charge on the page changes', async () => {
    const operations: string[] = [];
    const responses: Record<string, () => unknown> = {
      AllCharges: () => ({
        allCharges: {
          __typename: 'PaginatedCharges',
          nodes: [
            listed({ id: 'charge-1', userDescription: 'Rent' }),
            listed({ id: 'charge-2', userDescription: 'Gym' }),
          ],
          pageInfo: { __typename: 'PageInfo', totalPages: 1 },
        },
      }),
      DeleteCharge: () => ({ deleteCharge: true }),
      UpdateChargeAccountantApproval: () => ({ updateChargeAccountantApproval: 'APPROVED' }),
      AllTags: () => ({ allTags: [] }),
    };
    const client = makeClient(operations, responses);

    await act(async () => {
      root.render(
        <MemoryRouter>
          <Provider value={client}>
            <ListScreen />
          </Provider>
        </MemoryRouter>,
      );
    });
    await flush();

    const rowOf = (description: string): HTMLElement | undefined =>
      [...container.querySelectorAll<HTMLElement>('tbody tr')].find(row =>
        row.textContent?.includes(description),
      );
    const pointerDown = async (element: Element): Promise<void> => {
      await act(async () => {
        element.dispatchEvent(
          new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse' }),
        );
      });
    };
    const clickByText = async (selector: string, text: string): Promise<void> => {
      const element = [...document.body.querySelectorAll<HTMLElement>(selector)].find(
        el => el.textContent?.trim() === text,
      );
      expect(element, `${selector} "${text}"`).toBeDefined();
      await act(async () => {
        element!.click();
      });
    };
    expect(rowOf('Rent')).toBeDefined();
    expect(rowOf('Gym')).toBeDefined();

    // Delete the second charge from its actions menu.
    await pointerDown(rowOf('Gym')!.querySelector('button[aria-label="Charge actions"]')!);
    await clickByText('[role="menuitem"]', 'Delete Charge');
    await clickByText('button', 'Confirm');
    await flush();
    expect(operations).toContain('DeleteCharge');
    expect(rowOf('Gym')).toBeUndefined();

    // Approve the first one. The cache writes the status onto the charge and hands the list to
    // the screen again.
    await pointerDown(rowOf('Rent')!.querySelector('[data-accountant-status-trigger]')!);
    await clickByText('[role="menuitem"]', 'Approved');
    await flush();
    expect(operations).toContain('UpdateChargeAccountantApproval');

    expect(rowOf('Rent')).toBeDefined();
    expect(rowOf('Gym')).toBeUndefined();
  });

  it('refetches a row after an approval in a table whose list is not cached', async () => {
    // The cache can hold an older copy of a charge than such a table shows: from an earlier visit
    // to All Charges, say, with the charge edited on another screen since. Its rows must not
    // fall back to that copy.
    const operations: string[] = [];
    const responses: Record<string, () => unknown> = {
      AllCharges: () => ({
        allCharges: {
          __typename: 'PaginatedCharges',
          nodes: [listed({ userDescription: 'Before the edit' })],
          pageInfo: { __typename: 'PageInfo', totalPages: 1 },
        },
      }),
      UpdateChargeAccountantApproval: () => ({ updateChargeAccountantApproval: 'APPROVED' }),
      RefetchChargeForChargesTable: () => ({
        charge: listed({
          userDescription: 'After the edit',
          accountantApproval: 'APPROVED',
        }),
      }),
      AllTags: () => ({ allTags: [] }),
    };
    const client = makeClient(operations, responses);
    // An earlier visit to All Charges left its copy of the charge in the cache.
    await client
      .query(AllChargesDocument, LIST_VARIABLES, { requestPolicy: 'network-only' })
      .toPromise();

    // Another screen's table, fed by that screen's own query, shows the charge as it is now.
    await act(async () => {
      root.render(
        <MemoryRouter>
          <Provider value={client}>
            <ChargesTable
              // eslint-disable-next-line @typescript-eslint/no-explicit-any -- a raw fixture stands in for the masked fragment
              data={[listed({ userDescription: 'After the edit' })] as any}
            />
          </Provider>
        </MemoryRouter>,
      );
    });
    await flush();
    expect(container.textContent).toContain('After the edit');

    await act(async () => {
      container
        .querySelector('[data-accountant-status-trigger]')!
        .dispatchEvent(
          new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse' }),
        );
    });
    const approved = [...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
      item => item.textContent?.trim() === 'Approved',
    );
    await act(async () => {
      approved!.click();
    });
    await flush();

    expect(container.textContent).toContain('After the edit');
    expect(container.textContent).not.toContain('Before the edit');
    expect(operations.filter(name => name !== 'AllTags')).toEqual([
      'AllCharges',
      'UpdateChargeAccountantApproval',
      'RefetchChargeForChargesTable',
    ]);
  });
});
