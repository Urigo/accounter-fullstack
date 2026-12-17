import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { Client, Provider } from 'urql';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DocumentsScreenDocument } from '../../../../../gql/graphql.js';
import { FiltersContext } from '../../../../../providers/filters-context.js';
import { DocumentsReport } from '../index.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { useQueryMock, refetchMock } = vi.hoisted(() => ({
  useQueryMock: vi.fn<(options: { query: unknown }) => unknown>(),
  refetchMock: vi.fn<(options?: unknown) => void>(),
}));

vi.mock('urql', async importOriginal => ({
  ...(await importOriginal<typeof import('urql')>()),
  useQuery: useQueryMock,
}));
vi.mock('../../../../../hooks/use-url-filter-state.js', () => ({
  useUrlFilterState: () => [{ fromDate: '2026-01-01', toDate: '2026-12-31' }, vi.fn()],
}));
vi.mock('../../../../common/index.js', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../../common/index.js')>()),
  DataTablePagination: () => null,
  EditDocumentModal: () => null,
  UploadDocumentsModal: () => null,
}));
vi.mock('../documents-filters.js', () => ({ DocumentsFilters: () => null }));
// The dialog has tests of its own; here it is only what the screen opens, and how it is told.
vi.mock('../../../../charges/discussions/item-discussions-dialog.js', () => ({
  ItemDiscussionsDialog: ({
    target,
    onChange,
  }: {
    target: { kind: string; id: string } | null;
    onChange: () => void;
  }) => (
    <div data-dialog-target={target ? `${target.kind}:${target.id}` : ''}>
      <button type="button" data-dialog-change onClick={onChange} />
    </div>
  ),
}));

const document_ = (id: string, discussionSummary?: { total: number; open: number }) =>
  ({
    id,
    discussionSummary,
    documentType: 'INVOICE',
    image: null,
    file: null,
    description: null,
    remarks: null,
    charge: null,
    serialNumber: id,
    date: '2026-03-01',
    // A raw fixture stands in for the masked fragment.
  }) as never;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = window.document.createElement('div');
  window.document.body.append(container);
  root = createRoot(container);
  useQueryMock.mockReset();
  refetchMock.mockReset();
  // Other queries of the screen (the batch menu's) are asked too: they get no data.
  useQueryMock.mockImplementation(({ query }: { query: unknown }) => [
    {
      fetching: false,
      data:
        query === DocumentsScreenDocument
          ? {
              documentsByFilters: [
                document_('doc-open', { total: 2, open: 1 }),
                document_('doc-quiet', { total: 1, open: 0 }),
                // A document in no charge, with nothing said about it yet.
                document_('doc-none', { total: 0, open: 0 }),
              ],
            }
          : undefined,
    },
    refetchMock,
  ]);
  act(() =>
    root.render(
      <MemoryRouter>
        <Provider value={new Client({ url: 'http://localhost/graphql', exchanges: [] })}>
          <FiltersContext.Provider value={{ filtersContext: null, setFiltersContext: vi.fn() }}>
            <DocumentsReport />
          </FiltersContext.Provider>
        </Provider>
      </MemoryRouter>,
    ),
  );
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const counters = (): HTMLButtonElement[] => [
  ...container.querySelectorAll<HTMLButtonElement>('[data-discussion-counter]'),
];
const dialogTarget = (): string | undefined =>
  container.querySelector<HTMLElement>('[data-dialog-target]')?.dataset['dialogTarget'];

describe('All Documents: discussions', () => {
  it('asks for the discussion counts of every document next to the rows', () => {
    expect(JSON.stringify(DocumentsScreenDocument)).toContain('"value":"discussionSummary"');
  });

  it('shows the counter on each document that has discussions, in its looks', () => {
    expect(counters().map(button => [button.dataset.discussionCounter, button.textContent])).toEqual(
      [
        ['open', '1'],
        ['quiet', ''],
      ],
    );
  });

  it('opens the dialog on the document whose counter was pressed', () => {
    expect(dialogTarget()).toBe('');

    act(() => counters()[1]!.click());

    expect(dialogTarget()).toBe('document:doc-quiet');
  });

  it('reads the documents again after a change in the dialog, so the counter follows', () => {
    act(() => counters()[0]!.click());
    act(() => container.querySelector<HTMLButtonElement>('[data-dialog-change]')!.click());

    expect(refetchMock).toHaveBeenCalledWith({ requestPolicy: 'network-only' });
  });
});
