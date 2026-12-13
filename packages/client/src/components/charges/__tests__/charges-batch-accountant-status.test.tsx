import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Client, Provider, fetchExchange } from 'urql';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Table } from '@tanstack/react-table';
import { AccountantStatus } from '../../../gql/graphql.js';
import type { PaginatedTableFeaturesConfig } from '../../../lib/table-features.js';
import { ChargesBatchActionsMenu } from '../charges-batch-actions-menu.js';
import type { ChargeRow } from '../charges-table.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Request = { operationName: string; variables: Record<string, unknown> };

/** An urql client whose fetch records each request and answers the batch status mutation. */
function makeClient(requests: Request[], updatedIds?: string[]): Client {
  const mockFetch = (async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as Request;
    requests.push(body);
    const ids = updatedIds ?? (body.variables.chargeIds as string[]);
    const payload = JSON.stringify({
      data: {
        batchUpdateChargesAccountantApproval: {
          __typename: 'BatchUpdateChargesSuccessfulResult',
          charges: ids.map(id => ({
            __typename: 'CommonCharge',
            id,
            accountantApproval: body.variables.status,
          })),
        },
      },
    });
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
    preferGetMethod: false,
  });
}

type FakeRow = Pick<ChargeRow, 'id' | 'onSaved' | 'onApprovalSaved' | 'onChange'>;

/** Just enough of a table for the menu: the selected rows. */
function makeTable(rows: FakeRow[]): Table<PaginatedTableFeaturesConfig, ChargeRow> {
  return {
    getSelectedRowModel: () => ({ rows: rows.map(original => ({ original })) }),
  } as unknown as Table<PaginatedTableFeaturesConfig, ChargeRow>;
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = '';
});

function button(label: string): HTMLButtonElement {
  const found = [...document.body.querySelectorAll<HTMLButtonElement>('button')].find(
    el => el.textContent?.trim() === label,
  );
  if (!found) {
    throw new Error(`button "${label}" not found`);
  }
  return found;
}

/** Opens the "Accountant status" menu, picks a status and confirms it. */
async function setStatus(label: string): Promise<void> {
  act(() => {
    button('Accountant status').dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse' }),
    );
  });
  const item = [...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
    el => el.textContent?.trim() === label,
  );
  if (!item) {
    throw new Error(`menu item "${label}" not found`);
  }
  act(() => item.click());
  expect(document.body.textContent).toContain(`Set accountant status to "${label}"`);
  await act(async () => {
    button('Confirm').click();
    await new Promise(resolve => setTimeout(resolve, 0));
  });
}

describe('ChargesBatchActionsMenu: accountant status', () => {
  it('sets the picked status on every selected charge in one request', async () => {
    const requests: Request[] = [];
    const rows = ['charge-1', 'charge-2'].map(id => ({
      id,
      onChange: vi.fn(),
      onSaved: vi.fn(),
      onApprovalSaved: vi.fn(),
    }));
    act(() =>
      root.render(
        <Provider value={makeClient(requests)}>
          <ChargesBatchActionsMenu table={makeTable(rows)} variant="buttons" />
        </Provider>,
      ),
    );

    await setStatus('Approved');

    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      operationName: 'BatchUpdateChargesAccountantApproval',
      variables: { chargeIds: ['charge-1', 'charge-2'], status: 'APPROVED' },
    });
    // A store-backed table (All Charges) takes the status as is, without reloading the row.
    for (const row of rows) {
      expect(row.onApprovalSaved).toHaveBeenCalledWith(AccountantStatus.Approved);
      expect(row.onSaved).not.toHaveBeenCalled();
    }
  });

  it('reloads the rows of a table without a store, and only those the server updated', async () => {
    const requests: Request[] = [];
    const rows = ['charge-1', 'charge-2'].map(id => ({
      id,
      onChange: vi.fn(),
      onSaved: vi.fn(),
    }));
    act(() =>
      root.render(
        <Provider value={makeClient(requests, ['charge-2'])}>
          <ChargesBatchActionsMenu table={makeTable(rows)} variant="buttons" />
        </Provider>,
      ),
    );

    await setStatus('Pending');

    expect(requests[0].variables).toEqual({
      chargeIds: ['charge-1', 'charge-2'],
      status: 'PENDING',
    });
    expect(rows[0].onSaved).not.toHaveBeenCalled();
    expect(rows[1].onSaved).toHaveBeenCalledTimes(1);
  });

  it('sends nothing when the confirmation is cancelled', () => {
    const requests: Request[] = [];
    act(() =>
      root.render(
        <Provider value={makeClient(requests)}>
          <ChargesBatchActionsMenu
            table={makeTable([{ id: 'charge-1', onChange: vi.fn(), onSaved: vi.fn() }])}
            variant="buttons"
          />
        </Provider>,
      ),
    );
    act(() => {
      button('Accountant status').dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse' }),
      );
    });
    const item = [...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
      el => el.textContent?.trim() === 'Unapproved',
    );
    act(() => item!.click());
    act(() => button('Cancel').click());

    expect(requests).toEqual([]);
  });
});
