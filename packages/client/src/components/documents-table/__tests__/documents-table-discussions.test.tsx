import { act } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { Client, Provider } from 'urql';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ItemDiscussions } from '../../charges/discussions/discussion-counter.js';
import { DocumentsTable } from '../index.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const document = (id: string) =>
  ({
    id,
    documentType: 'INVOICE',
    image: null,
    file: null,
    description: null,
    remarks: null,
    charge: { id: 'charge-1' },
    serialNumber: id,
    date: '2026-03-01',
    // A raw fixture stands in for the masked fragment.
  }) as never;

describe('the documents table: the discussion counter on a row', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = window.document.createElement('div');
    window.document.body.append(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const render = (discussions?: ItemDiscussions): void =>
    act(() =>
      root.render(
        <MemoryRouter>
          <Provider value={new Client({ url: 'http://localhost/graphql', exchanges: [] })}>
            <DocumentsTable
              documentsProps={[document('doc-1'), document('doc-2'), document('doc-3')]}
              columnIds={['serial', 'discussions']}
              discussions={discussions}
            />
          </Provider>
        </MemoryRouter>,
      ),
    );

  const counters = (): HTMLButtonElement[] => [
    ...container.querySelectorAll<HTMLButtonElement>('[data-discussion-counter]'),
  ];

  it('shows each row’s counter, in its three looks, and opens the item it is on', () => {
    const onOpen = vi.fn<(itemId: string) => void>();
    render({
      summaries: new Map([
        ['doc-1', { total: 3, open: 2 }],
        ['doc-2', { total: 1, open: 0 }],
        ['doc-3', { total: 0, open: 0 }],
      ]),
      onOpen,
    });

    expect(counters().map(button => [button.dataset.discussionCounter, button.textContent])).toEqual(
      [
        ['open', '2'],
        ['quiet', ''],
      ],
    );

    act(() => counters()[1]!.click());
    expect(onOpen).toHaveBeenCalledWith('doc-2');
  });

  it('shows no counter, and no column for it, where the table is not given the discussions', () => {
    render(undefined);
    expect(counters()).toEqual([]);
    expect(container.textContent).not.toContain('Discussions');
  });
});
