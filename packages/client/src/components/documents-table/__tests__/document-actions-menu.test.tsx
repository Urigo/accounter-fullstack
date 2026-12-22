import { act, type ReactElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DocumentsTableRowType } from '../columns.js';
import { DocumentActionsMenu } from '../document-actions-menu.js';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

// The menu's own behaviour is Radix's; here only which items it offers and what they do matters.
vi.mock('../../ui/dropdown-menu.js', () => ({
  DropdownMenu: ({ children }: { children: ReactNode }): ReactElement => <>{children}</>,
  DropdownMenuTrigger: (): null => null,
  DropdownMenuContent: ({ children }: { children: ReactNode }): ReactElement => <>{children}</>,
  DropdownMenuLabel: (): null => null,
  DropdownMenuSeparator: (): null => null,
  DropdownMenuItem: ({
    children,
    disabled,
    onSelect,
    asChild,
  }: {
    children: ReactNode;
    disabled?: boolean;
    onSelect?: () => void;
    asChild?: boolean;
  }): ReactElement =>
    asChild ? (
      <>{children}</>
    ) : (
      <button type="button" disabled={disabled} onClick={() => onSelect?.()}>
        {children}
      </button>
    ),
}));
// The dialogs the other items open are not under test.
vi.mock('../../common/index.js', () => ({
  CloseDocumentButton: (): null => null,
  DeleteDocumentButton: (): null => null,
  DocumentImageDrawer: (): null => null,
  PreviewDocumentModal: (): null => null,
  ReprocessDocumentOcrButton: (): null => null,
  UnlinkDocumentButton: (): null => null,
}));

const row = (extra: Partial<DocumentsTableRowType> = {}): DocumentsTableRowType =>
  ({
    id: 'doc-1',
    documentType: 'INVOICE',
    image: null,
    file: null,
    charge: { id: 'charge-1' },
    editDocument: vi.fn(),
    onUpdate: vi.fn(),
    onChargeDeleted: vi.fn(),
    ...extra,
  }) as unknown as DocumentsTableRowType;

describe('DocumentActionsMenu: Start Discussion', () => {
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

  const render = (document: DocumentsTableRowType): void =>
    act(() =>
      root.render(
        <MemoryRouter>
          <DocumentActionsMenu document={document} />
        </MemoryRouter>,
      ),
    );

  const startItem = (): HTMLButtonElement | undefined =>
    [...container.querySelectorAll<HTMLButtonElement>('button')].find(
      button => button.textContent === 'Start Discussion',
    );

  it('opens the document’s discussions, where the table shows them', () => {
    const onOpen = vi.fn<() => void>();
    render(row({ discussions: { summary: undefined, onOpen } }));

    act(() => startItem()!.click());
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('is not offered where the table shows no discussions', () => {
    render(row());
    expect(startItem()).toBeUndefined();
  });
});

describe('DocumentActionsMenu: issuing out of a document', () => {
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

  const itemsFor = (document: DocumentsTableRowType): string[] => {
    act(() =>
      root.render(
        <MemoryRouter>
          <DocumentActionsMenu document={document} />
        </MemoryRouter>,
      ),
    );
    return [...container.querySelectorAll('button')].map(button => button.textContent ?? '');
  };
  const issued = (documentType: string, status: 'OPEN' | 'CLOSED') =>
    row({ documentType, issuedDocumentInfo: { status } } as Partial<DocumentsTableRowType>);
  const ISSUE = 'Issue Document out of This Document';
  const CLOSE = 'Close Document';

  it('offers to issue out of, and to close, a document issued here that is still open', () => {
    for (const type of ['INVOICE', 'PROFORMA', 'INVOICE_RECEIPT']) {
      expect(itemsFor(issued(type, 'OPEN'))).toEqual(expect.arrayContaining([ISSUE, CLOSE]));
    }
  });

  // Green Invoice issues an invoice-receipt already closed: a credit invoice can still cancel it
  it('offers to issue out of a closed invoice-receipt, which cannot be closed again', () => {
    const items = itemsFor(issued('INVOICE_RECEIPT', 'CLOSED'));
    expect(items).toContain(ISSUE);
    expect(items).not.toContain(CLOSE);
  });

  it('offers neither for a closed invoice, or for a document not issued here', () => {
    for (const document of [issued('INVOICE', 'CLOSED'), issued('RECEIPT', 'CLOSED'), row()]) {
      const items = itemsFor(document);
      expect(items).not.toContain(ISSUE);
      expect(items).not.toContain(CLOSE);
    }
  });
});
