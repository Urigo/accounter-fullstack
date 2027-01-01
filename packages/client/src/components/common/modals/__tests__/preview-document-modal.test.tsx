import { act, type ReactElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DocumentType } from '../../../../gql/schema-types.js';
import {
  convertNewDocumentDraftFragmentIntoPreviewDocumentInput,
  type DocumentDraft,
} from '../../forms/issue-document/document-draft.js';
import { PreviewDocumentModal } from '../preview-document-modal.js';

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

/**
 * The "Issue document" dialog: it loads the draft of the charge or of the document it was opened
 * for, and hands it to the issue form as the form's input.
 */

type QueryArgs = { query: unknown; pause?: boolean; variables?: Record<string, unknown> };
type QueryState = { data?: unknown; fetching: boolean; error?: unknown };

const { useQueryMock, generateDocumentMock } = vi.hoisted(() => ({
  useQueryMock: vi.fn<(args: QueryArgs) => [QueryState, () => void]>(),
  generateDocumentMock: vi.fn<(props: { initialFormData?: unknown; chargeId?: string }) => void>(),
}));

vi.mock('../../../../relay/form-query.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  useFormQuery: (await import('../../../../relay/testing.js')).mockedFormQuery(useQueryMock),
}));
vi.mock('../../documents/issue-document/index.js', () => ({
  GenerateDocument: (props: { initialFormData?: unknown; chargeId?: string }): ReactElement => {
    generateDocumentMock(props);
    return <div data-testid="issue-form" />;
  },
}));
// Radix renders the dialog in a portal; here only whether it is open matters
vi.mock('../../../ui/dialog.js', () => ({
  Dialog: ({ open, children }: { open: boolean; children: ReactNode }): ReactElement => (
    <div data-open={open}>{children}</div>
  ),
  DialogTrigger: ({ children }: { children: ReactNode }): ReactElement => <>{children}</>,
  DialogContent: ({ children }: { children: ReactNode }): ReactElement => <>{children}</>,
  DialogHeader: ({ children }: { children: ReactNode }): ReactElement => <>{children}</>,
  DialogTitle: ({ children }: { children: ReactNode }): ReactElement => <>{children}</>,
}));

const draft = (extra: Partial<DocumentDraft> = {}): DocumentDraft =>
  ({
    __typename: 'DocumentDraft',
    description: null,
    remarks: 'Receipt for Tax Invoice 50001',
    footer: null,
    type: DocumentType.Receipt,
    date: '2026-03-17',
    dueDate: null,
    language: 'ENGLISH',
    currency: 'USD',
    vatType: 'EXEMPT',
    discount: null,
    rounding: false,
    signed: true,
    maxPayments: null,
    client: {
      id: 'client-1',
      originalBusiness: {
        id: 'business-1',
        name: 'Client Ltd',
        address: null,
        city: 'London',
        zipCode: null,
        country: { id: 'GBR', code: 'GBR' },
        governmentId: null,
        phoneNumber: null,
      },
      integrations: { id: 'integrations-1' },
      emails: ['billing@client.example'],
    },
    income: [
      {
        currency: 'USD',
        currencyRate: null,
        description: 'License',
        itemId: '',
        price: 2000,
        quantity: 1,
        vatRate: null,
        vatType: 'EXEMPT',
      },
    ],
    payment: [
      {
        currency: 'USD',
        currencyRate: null,
        date: '2026-03-17',
        price: 800,
        type: 'WIRE_TRANSFER',
        bankName: '12',
        bankBranch: '345',
        bankAccount: '123456',
        chequeNum: null,
        accountId: 'account-1',
        transactionId: 'tx-2',
        cardType: null,
        cardNum: null,
        numPayments: null,
        firstPayment: null,
      },
    ],
    linkedDocumentIds: ['gi-1'],
    linkedPaymentId: null,
    linkType: 'LINK',
    ...extra,
  }) as unknown as DocumentDraft;

describe('convertNewDocumentDraftFragmentIntoPreviewDocumentInput', () => {
  it('turns the draft into the form’s input, leaving out what the draft has no value for', () => {
    const input = convertNewDocumentDraftFragmentIntoPreviewDocumentInput(draft());

    expect(input).toMatchObject({
      type: DocumentType.Receipt,
      remarks: 'Receipt for Tax Invoice 50001',
      currency: 'USD',
      date: '2026-03-17',
      description: undefined,
      dueDate: undefined,
      maxPayments: undefined,
      linkedDocumentIds: ['gi-1'],
      linkType: 'LINK',
      linkedPaymentId: undefined,
      client: {
        id: 'client-1',
        name: 'Client Ltd',
        city: 'London',
        country: 'GBR',
        emails: ['billing@client.example'],
        address: undefined,
        taxId: undefined,
      },
    });
    expect(input.income).toEqual([
      expect.objectContaining({ price: 2000, itemId: undefined, vatRate: undefined }),
    ]);
    expect(input.payment).toEqual([
      expect.objectContaining({
        price: 800,
        type: 'WIRE_TRANSFER',
        bankName: '12',
        transactionId: 'tx-2',
        cardNum: undefined,
        chequeNum: undefined,
      }),
    ]);
  });

  it('takes a requested type over the draft’s', () => {
    expect(
      convertNewDocumentDraftFragmentIntoPreviewDocumentInput(draft(), DocumentType.Proforma).type,
    ).toBe(DocumentType.Proforma);
  });

  it('issues a credit invoice in the currency of the lines it credits', () => {
    const input = convertNewDocumentDraftFragmentIntoPreviewDocumentInput(
      draft({ currency: 'ILS', remarks: 'Credit Note for Tax Invoice 50001' }),
      DocumentType.CreditInvoice,
    );

    expect(input).toMatchObject({
      type: DocumentType.CreditInvoice,
      currency: 'USD',
      remarks: 'Credit Note for Tax Invoice 50001',
    });
  });

  it('names a credit invoice drafted from a receipt’s remarks', () => {
    const input = convertNewDocumentDraftFragmentIntoPreviewDocumentInput(
      draft({ remarks: 'Receipt for Tax Invoice 50001' }),
      DocumentType.CreditInvoice,
    );

    expect(input.remarks).toBe('Credit Note for Tax Invoice 50001');
  });

  it('keeps the name of the invoice-receipt a credit invoice cancels', () => {
    const input = convertNewDocumentDraftFragmentIntoPreviewDocumentInput(
      draft({ remarks: 'Credit Note for Invoice / Receipt 40001' }),
      DocumentType.CreditInvoice,
    );

    expect(input.remarks).toBe('Credit Note for Invoice / Receipt 40001');
  });
});

describe('PreviewDocumentModal', () => {
  let container: HTMLDivElement;
  let root: Root;
  let states: Map<unknown, QueryState>;
  const refetch = vi.fn<() => void>();

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    states = new Map();
    refetch.mockReset();
    generateDocumentMock.mockReset();
    useQueryMock.mockReset();
    useQueryMock.mockImplementation(({ query }) => [
      states.get(query) ?? { fetching: false },
      refetch,
    ]);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const render = (element: ReactElement): void => act(() => root.render(element));
  const callsFor = (query: unknown) =>
    useQueryMock.mock.calls.map(([args]) => args).filter(args => args.query === query);

  it('loads nothing while closed', () => {
    render(<PreviewDocumentModal chargeId="charge-1" />);

    expect(callsFor('PreviewDocumentModalByChargeQuery').every(args => args.pause)).toBe(true);
    expect(refetch).not.toHaveBeenCalled();
    expect(container.querySelector('[data-open]')?.getAttribute('data-open')).toBe('false');
  });

  it('loads the charge’s draft once open, and hands it to the issue form', () => {
    states.set('PreviewDocumentModalByChargeQuery', {
      fetching: false,
      data: { newDocumentDraftByCharge: draft() },
    });

    render(<PreviewDocumentModal chargeId="charge-1" open setOpen={vi.fn()} />);

    const last = callsFor('PreviewDocumentModalByChargeQuery').at(-1)!;
    expect(last).toMatchObject({ pause: false, variables: { chargeId: 'charge-1' } });
    expect(callsFor('PreviewDocumentModalByDocumentQuery').at(-1)!.pause).toBe(true);
    expect(generateDocumentMock).toHaveBeenLastCalledWith(
      expect.objectContaining({
        chargeId: 'charge-1',
        initialFormData: expect.objectContaining({
          type: DocumentType.Receipt,
          payment: [expect.objectContaining({ transactionId: 'tx-2' })],
        }),
      }),
    );
  });

  it('loads a document’s draft of the type asked for', () => {
    states.set('PreviewDocumentModalByDocumentQuery', {
      fetching: false,
      data: { newDocumentDraftByDocument: draft({ type: DocumentType.CreditInvoice }) },
    });

    render(
      <PreviewDocumentModal
        documentId="doc-1"
        documentType={DocumentType.CreditInvoice}
        open
        setOpen={vi.fn()}
      />,
    );

    expect(callsFor('PreviewDocumentModalByDocumentQuery').at(-1)).toMatchObject({
      pause: false,
      variables: { documentId: 'doc-1', type: DocumentType.CreditInvoice },
    });
    expect(generateDocumentMock).toHaveBeenLastCalledWith(
      expect.objectContaining({
        initialFormData: expect.objectContaining({ type: DocumentType.CreditInvoice }),
      }),
    );
  });

  it('shows a spinner instead of the form while the draft loads', () => {
    states.set('PreviewDocumentModalByChargeQuery', { fetching: true });

    render(<PreviewDocumentModal chargeId="charge-1" open setOpen={vi.fn()} />);

    expect(container.querySelector('[data-testid="issue-form"]')).toBeNull();
    expect(generateDocumentMock).not.toHaveBeenCalled();
  });
});
