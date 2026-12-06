// @vitest-environment happy-dom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { Client, Provider, fetchExchange } from 'urql';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FollowUpsProvider, useFollowUps } from '../../../providers/follow-ups.js';
import { ChargesTable } from '../charges-table.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type ChargeFixture = ReturnType<typeof makeCharge>;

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
    totalAmount: { raw: -100, currency: 'ILS' },
    vat: { raw: -15 },
    counterparty: { name: 'Acme', id: 'business-1' },
    userDescription: null as string | null,
    tags: [{ id: 'tag-1', name: 'Office', namePath: null }],
    taxCategory: { id: 'tax-1', name: 'Expenses' },
    metadata: {
      __typename: 'ChargeMetadata',
      transactionsCount: 1,
      documentsCount: 1,
      ledgerCount: 0,
      miscExpensesCount: 0,
      depreciationRecordsCount: 0,
      invalidLedger: null,
    },
    accountantApproval: 'UNAPPROVED',
    validationData: { missingInfo: [] as string[] },
    missingInfoSuggestions: { description: null as string | null, tags: [] },
    ...overrides,
  };
}

/** Builds an urql client backed by a scripted, request-recording fetch. */
function makeClient(
  operations: string[],
  responses: Record<string, (variables: Record<string, unknown>) => unknown>,
): Client {
  const mockFetch = (async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as {
      operationName: string;
      variables?: Record<string, unknown>;
    };
    operations.push(body.operationName);
    const data = (responses[body.operationName] ?? (() => ({})))(body.variables ?? {});
    const payload = JSON.stringify({ data });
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
    exchanges: [fetchExchange],
    fetch: mockFetch,
    // Keep every operation on POST so the harness can read the body.
    preferGetMethod: false,
  });
}

/** Stands in for the header's inbox: reviews the newest follow-up. */
function ReviewNewestFollowUp() {
  const { followUps, review } = useFollowUps();
  return (
    <button
      type="button"
      data-testid="review-follow-up"
      disabled={followUps.length === 0}
      onClick={() => review(followUps[0].id)}
    >
      {followUps.length}
    </button>
  );
}

describe('charges table row refetch', () => {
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

  async function renderTable(client: Client, ...charges: ChargeFixture[]): Promise<void> {
    await act(async () => {
      root.render(
        <MemoryRouter>
          <Provider value={client}>
            <FollowUpsProvider>
              {/* eslint-disable-next-line @typescript-eslint/no-explicit-any -- raw fixtures stand in for the masked fragments */}
              <ChargesTable data={charges as any} />
              <ReviewNewestFollowUp />
            </FollowUpsProvider>
          </Provider>
        </MemoryRouter>,
      );
    });
  }

  /** The green "confirm suggestion" mini button rendered next to a missing-info cell. */
  function confirmButtons(): HTMLElement[] {
    return [...container.querySelectorAll<HTMLElement>('button.text-green-500')];
  }

  async function click(element: HTMLElement): Promise<void> {
    await act(async () => {
      element.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await flush();
  }

  it('refetches the charge and repaints the row after a description suggestion is confirmed', async () => {
    const operations: string[] = [];
    const client = makeClient(operations, {
      UpdateCharge: () => ({
        updateCharge: { __typename: 'UpdateChargeSuccessfulResult', charge: { id: 'charge-1' } },
      }),
      SimilarCharges: () => ({ similarCharges: [] }),
      RefetchChargeForChargesTable: () => ({
        charge: makeCharge({ userDescription: 'Confirmed description' }),
      }),
    });

    await renderTable(
      client,
      makeCharge({
        validationData: { missingInfo: ['DESCRIPTION'] },
        missingInfoSuggestions: { description: 'Suggested description', tags: [] },
      }),
    );

    expect(container.textContent).toContain('Suggested description');

    const [confirm] = confirmButtons();
    expect(confirm).toBeDefined();
    await click(confirm);

    expect(operations).toContain('UpdateCharge');
    expect(operations).toContain('RefetchChargeForChargesTable');
    expect(container.textContent).toContain('Confirmed description');
    expect(container.textContent).not.toContain('Suggested description');
  });

  it('reads the discussion counter again with the row, so a change to a discussion shows on it', async () => {
    const operations: string[] = [];
    const client = makeClient(operations, {
      UpdateCharge: () => ({
        updateCharge: { __typename: 'UpdateChargeSuccessfulResult', charge: { id: 'charge-1' } },
      }),
      SimilarCharges: () => ({ similarCharges: [] }),
      // The issue was resolved meanwhile: the charge keeps its discussions, with none open.
      RefetchChargeForChargesTable: () => ({
        charge: makeCharge({ discussionSummary: { total: 2, open: 0 } }),
      }),
    });

    await renderTable(
      client,
      makeCharge({
        discussionSummary: { total: 2, open: 1 },
        validationData: { missingInfo: ['DESCRIPTION'] },
        missingInfoSuggestions: { description: 'Suggested description', tags: [] },
      }),
    );
    const counter = (): HTMLElement | null =>
      container.querySelector<HTMLElement>('[data-discussion-counter]');
    expect(counter()?.dataset.discussionCounter).toBe('open');
    expect(counter()?.textContent).toBe('1');

    // Any change that refetches the row: here, accepting a suggestion.
    await click(confirmButtons()[0]!);

    expect(operations).toContain('RefetchChargeForChargesTable');
    expect(counter()?.dataset.discussionCounter).toBe('quiet');
    expect(counter()?.textContent).toBe('');
  });

  it('shows no counter on a charge with no discussions', async () => {
    await renderTable(makeClient([], {}), makeCharge({ discussionSummary: { total: 0, open: 0 } }));
    expect(container.querySelector('[data-discussion-counter]')).toBeNull();
  });

  it('keeps the row refetchable after the row data was replaced by an earlier refetch', async () => {
    const operations: string[] = [];
    let refetchCount = 0;
    const client = makeClient(operations, {
      UpdateCharge: () => ({
        updateCharge: { __typename: 'UpdateChargeSuccessfulResult', charge: { id: 'charge-1' } },
      }),
      SimilarCharges: () => ({ similarCharges: [] }),
      RefetchChargeForChargesTable: () => {
        refetchCount += 1;
        return refetchCount === 1
          ? {
              charge: makeCharge({
                userDescription: 'Confirmed description',
                tags: [],
                validationData: { missingInfo: ['TAGS'] },
                missingInfoSuggestions: {
                  description: null,
                  tags: [{ id: 'tag-9', name: 'Suggested tag', namePath: null }],
                },
              }),
            }
          : {
              charge: makeCharge({
                userDescription: 'Confirmed description',
                tags: [{ id: 'tag-9', name: 'Suggested tag', namePath: null }],
              }),
            };
      },
    });

    await renderTable(
      client,
      makeCharge({
        tags: [],
        validationData: { missingInfo: ['DESCRIPTION', 'TAGS'] },
        missingInfoSuggestions: {
          description: 'Suggested description',
          tags: [{ id: 'tag-9', name: 'Suggested tag', namePath: null }],
        },
      }),
    );

    // Confirm the description suggestion (first green button, Description column).
    await click(confirmButtons()[0]);
    expect(refetchCount).toBe(1);
    expect(container.textContent).toContain('Confirmed description');

    // Second action on the same row: `updateCharge` swapped the row object for a fresh one whose
    // `onChange` is an inert stub, so this only refetches if the handler was re-threaded.
    const remaining = confirmButtons();
    expect(remaining).toHaveLength(1);
    await click(remaining[0]);
    expect(refetchCount).toBe(2);
    expect(confirmButtons()).toHaveLength(0);
  });

  /** The button that opens the newest follow-up; its text is how many are waiting. */
  function reviewFollowUp(): HTMLButtonElement {
    return container.querySelector<HTMLButtonElement>('[data-testid="review-follow-up"]')!;
  }

  /** The similar-charges dialog renders through a portal on `document.body`, not into `container`. */
  function dialog(): HTMLElement | null {
    return document.body.querySelector<HTMLElement>('[role="dialog"]');
  }

  function buttonByText(scope: ParentNode, text: string): HTMLElement | undefined {
    return [...scope.querySelectorAll<HTMLElement>('button')].find(
      element => element.textContent?.trim() === text,
    );
  }

  it('refreshes the other charges a similar-charges approval updated', async () => {
    const operations: string[] = [];
    const refetched: string[] = [];
    const batched: string[][] = [];
    // Flipped by the batch mutation: until then the refetch answers with the pre-approval charge,
    // exactly as the server would.
    let approved = false;

    const client = makeClient(operations, {
      UpdateCharge: () => ({
        updateCharge: { __typename: 'UpdateChargeSuccessfulResult', charge: { id: 'charge-1' } },
      }),
      // `charge-2` is a row in the table *and* a similar charge — the case that used to go stale.
      SimilarCharges: () => ({
        similarCharges: [
          {
            id: 'charge-2',
            __typename: 'CommonCharge',
            counterparty: { name: 'Acme', id: 'business-1' },
            minEventDate: '2024-01-02',
            minDebitDate: null,
            minDocumentsDate: null,
            totalAmount: { raw: -50, formatted: '-50 ILS' },
            vat: { raw: -7, formatted: '-7 ILS' },
            userDescription: null,
            tags: [],
            taxCategory: { id: 'tax-1', name: 'Expenses' },
            metadata: {
              transactionsCount: 1,
              documentsCount: 0,
              ledgerCount: 0,
              miscExpensesCount: 0,
              depreciationRecordsCount: 0,
            },
          },
        ],
      }),
      BatchUpdateCharges: () => {
        approved = true;
        return {
          batchUpdateCharges: {
            __typename: 'BatchUpdateChargesSuccessfulResult',
            charges: [{ id: 'charge-2' }],
          },
        };
      },
      RefetchChargeForChargesTable: variables => {
        const chargeId = String(variables.chargeId);
        refetched.push(chargeId);
        if (chargeId === 'charge-1') {
          return { charge: makeCharge({ userDescription: 'Confirmed description' }) };
        }
        return {
          charge: makeCharge({
            id: 'charge-2',
            userDescription: approved ? 'Confirmed description' : 'Stale description',
          }),
        };
      },
      ChargesTableRowsRefresh: variables => {
        const chargeIds = variables.chargeIds as string[];
        batched.push(chargeIds);
        return {
          chargesByIDs: chargeIds.map(id =>
            makeCharge({
              id,
              userDescription: approved ? 'Confirmed description' : 'Stale description',
            }),
          ),
        };
      },
    });

    await renderTable(
      client,
      makeCharge({
        validationData: { missingInfo: ['DESCRIPTION'] },
        missingInfoSuggestions: { description: 'Suggested description', tags: [] },
      }),
      makeCharge({ id: 'charge-2', userDescription: 'Stale description' }),
    );

    // Confirming charge-1's suggestion refreshes its own row and offers its similar charges as a
    // follow-up, without opening anything.
    await click(confirmButtons()[0]);
    expect(container.textContent).toContain('Confirmed description');
    expect(container.textContent).toContain('Stale description');
    expect(dialog()).toBeNull();
    expect(reviewFollowUp().textContent).toBe('1');

    await click(reviewFollowUp());
    const modal = dialog();
    expect(modal).not.toBeNull();

    // The header checkbox selects every charge the dialog is offering — here, just charge-2.
    const selectAll = modal!.querySelector<HTMLElement>('[role="checkbox"]');
    expect(selectAll).not.toBeNull();
    await click(selectAll!);

    const approve = buttonByText(modal!, 'Approve selected');
    expect(approve).toBeDefined();
    await click(approve!);

    expect(operations).toContain('BatchUpdateCharges');
    // The approval only ever touched charge-2, so that is the row that had to be refreshed: read
    // through the table's batched refresh, not the row's own refetch.
    expect(batched).toEqual([['charge-2']]);
    expect(refetched).not.toContain('charge-2');
    expect(container.textContent).not.toContain('Stale description');
    // Approved, so the follow-up is done.
    expect(reviewFollowUp().textContent).toBe('0');
  });

  it('keeps the follow-up when its review is closed without a decision', async () => {
    const client = makeClient([], {
      UpdateCharge: () => ({
        updateCharge: { __typename: 'UpdateChargeSuccessfulResult', charge: { id: 'charge-1' } },
      }),
      SimilarCharges: () => ({
        similarCharges: [
          {
            id: 'charge-2',
            __typename: 'CommonCharge',
            counterparty: { name: 'Acme', id: 'business-1' },
            minEventDate: '2024-01-02',
            minDebitDate: null,
            minDocumentsDate: null,
            totalAmount: { raw: -50, formatted: '-50 ILS' },
            vat: { raw: -7, formatted: '-7 ILS' },
            userDescription: null,
            tags: [],
            taxCategory: { id: 'tax-1', name: 'Expenses' },
            metadata: {
              transactionsCount: 1,
              documentsCount: 0,
              ledgerCount: 0,
              miscExpensesCount: 0,
              depreciationRecordsCount: 0,
            },
          },
        ],
      }),
      RefetchChargeForChargesTable: () => ({
        charge: makeCharge({ userDescription: 'Confirmed description' }),
      }),
    });

    await renderTable(
      client,
      makeCharge({
        validationData: { missingInfo: ['DESCRIPTION'] },
        missingInfoSuggestions: { description: 'Suggested description', tags: [] },
      }),
    );

    await click(confirmButtons()[0]);
    await click(reviewFollowUp());
    expect(dialog()).not.toBeNull();

    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    await flush();

    expect(dialog()).toBeNull();
    expect(reviewFollowUp().textContent).toBe('1');
  });

  it('keeps a batched refresh over a row that refetched itself earlier', async () => {
    const operations: string[] = [];
    const client = makeClient(operations, {
      UpdateCharge: () => ({
        updateCharge: { __typename: 'UpdateChargeSuccessfulResult', charge: { id: 'charge-1' } },
      }),
      SimilarCharges: () => ({
        similarCharges: [
          {
            id: 'charge-2',
            __typename: 'CommonCharge',
            counterparty: { name: 'Acme', id: 'business-1' },
            minEventDate: '2024-01-02',
            minDebitDate: null,
            minDocumentsDate: null,
            totalAmount: { raw: -50, formatted: '-50 ILS' },
            vat: { raw: -7, formatted: '-7 ILS' },
            userDescription: null,
            tags: [],
            taxCategory: { id: 'tax-1', name: 'Expenses' },
            metadata: {
              transactionsCount: 1,
              documentsCount: 0,
              ledgerCount: 0,
              miscExpensesCount: 0,
              depreciationRecordsCount: 0,
            },
          },
        ],
      }),
      // The server reports charge-1 as changed too, so the batch reads it again.
      BatchUpdateCharges: () => ({
        batchUpdateCharges: {
          __typename: 'BatchUpdateChargesSuccessfulResult',
          charges: [{ id: 'charge-1' }, { id: 'charge-2' }],
        },
      }),
      RefetchChargeForChargesTable: () => ({
        charge: makeCharge({ userDescription: 'Confirmed description' }),
      }),
      ChargesTableRowsRefresh: variables => ({
        chargesByIDs: (variables.chargeIds as string[]).map(id =>
          makeCharge({ id, userDescription: `Batched ${id}` }),
        ),
      }),
    });

    await renderTable(
      client,
      makeCharge({
        validationData: { missingInfo: ['DESCRIPTION'] },
        missingInfoSuggestions: { description: 'Suggested description', tags: [] },
      }),
      makeCharge({ id: 'charge-2', userDescription: 'Stale description' }),
    );

    // charge-1 refetches itself first, which leaves that older result with its row.
    await click(confirmButtons()[0]);
    expect(container.textContent).toContain('Confirmed description');

    const modal = dialog();
    await click(modal!.querySelector<HTMLElement>('[role="checkbox"]')!);
    await click(buttonByText(modal!, 'Approve selected')!);

    // The batch's newer charge-1 stays: the row's own, older result is not put back over it.
    expect(container.textContent).toContain('Batched charge-1');
    expect(container.textContent).toContain('Batched charge-2');
    expect(container.textContent).not.toContain('Confirmed description');
  });

  it('leaves charges that are not in the table alone', async () => {
    const operations: string[] = [];
    const refetched: string[] = [];

    const client = makeClient(operations, {
      UpdateCharge: () => ({
        updateCharge: { __typename: 'UpdateChargeSuccessfulResult', charge: { id: 'charge-1' } },
      }),
      SimilarCharges: () => ({
        similarCharges: [
          {
            id: 'charge-elsewhere',
            __typename: 'CommonCharge',
            counterparty: { name: 'Acme', id: 'business-1' },
            minEventDate: '2024-01-02',
            minDebitDate: null,
            minDocumentsDate: null,
            totalAmount: { raw: -50, formatted: '-50 ILS' },
            vat: { raw: -7, formatted: '-7 ILS' },
            userDescription: null,
            tags: [],
            taxCategory: { id: 'tax-1', name: 'Expenses' },
            metadata: {
              transactionsCount: 1,
              documentsCount: 0,
              ledgerCount: 0,
              miscExpensesCount: 0,
              depreciationRecordsCount: 0,
            },
          },
        ],
      }),
      BatchUpdateCharges: () => ({
        batchUpdateCharges: {
          __typename: 'BatchUpdateChargesSuccessfulResult',
          charges: [{ id: 'charge-elsewhere' }],
        },
      }),
      RefetchChargeForChargesTable: variables => {
        refetched.push(String(variables.chargeId));
        return { charge: makeCharge({ userDescription: 'Confirmed description' }) };
      },
      ChargesTableRowsRefresh: variables => {
        refetched.push(...(variables.chargeIds as string[]));
        return { chargesByIDs: [] };
      },
    });

    await renderTable(
      client,
      makeCharge({
        validationData: { missingInfo: ['DESCRIPTION'] },
        missingInfoSuggestions: { description: 'Suggested description', tags: [] },
      }),
    );

    await click(confirmButtons()[0]);
    await click(reviewFollowUp());

    const modal = dialog();
    expect(modal).not.toBeNull();
    await click(modal!.querySelector<HTMLElement>('[role="checkbox"]')!);
    await click(buttonByText(modal!, 'Approve selected')!);

    expect(operations).toContain('BatchUpdateCharges');
    // Only charge-1's own post-mutation refresh; the approved charge isn't rendered anywhere, so
    // no batched refresh is sent at all.
    expect(refetched).not.toContain('charge-elsewhere');
    expect(operations).not.toContain('ChargesTableRowsRefresh');
  });
});
