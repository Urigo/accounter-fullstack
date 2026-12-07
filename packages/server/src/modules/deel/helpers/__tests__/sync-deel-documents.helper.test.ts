import type { Injector } from 'graphql-modules';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import type { Invoice, PaymentReceipts } from '../../../app-providers/deel/schemas.js';
import { deleteChargesIfEmpty } from '../../../charges/helpers/delete-empty-charges.helper.js';
import { ChargesProvider } from '../../../charges/providers/charges.provider.js';
import type { IGetChargesByIdsResult } from '../../../charges/types.js';
import {
  fetchAndFilterInvoices,
  fetchPaymentBreakdowns,
  fetchReceipts,
  getChargeMatchesForPayments,
  getDeelChargeDescription,
  getReceiptContractIds,
  insertDeelInvoiceRecord,
  matchInvoicesWithPayments,
  updateDeelInvoiceRecord,
  type DeelInvoiceMatch,
} from '../deel.helper.js';
import { syncDeelDocuments } from '../sync-deel-documents.helper.js';

vi.mock('../deel.helper.js', () => ({
  createDeelInvoiceMatchFromUnmatchedInvoice: vi.fn((invoice: Invoice) => invoice),
  fetchAndFilterInvoices: vi.fn(),
  fetchPaymentBreakdowns: vi.fn(),
  fetchReceipts: vi.fn(),
  getChargeMatchesForPayments: vi.fn(),
  getContractsFromPaymentBreakdowns: vi.fn(() => []),
  getDeelChargeDescription: vi.fn(async () => 'Deel payment for Dana'),
  getReceiptContractIds: vi.fn(() => ['contract-c']),
  insertDeelInvoiceRecord: vi.fn(),
  matchInvoicesWithPayments: vi.fn(),
  updateDeelInvoiceRecord: vi.fn(),
  validateContracts: vi.fn(),
}));
vi.mock('../../../charges/helpers/delete-empty-charges.helper.js', () => ({
  deleteChargesIfEmpty: vi.fn(),
}));

const invoice = (id: string) => ({ id, label: `INV-${id}` }) as Invoice;
const match = (id: string, receiptId: string) =>
  ({ id, label: `INV-${id}`, breakdown_receipt_id: receiptId }) as DeelInvoiceMatch;
const receipt = (id: string): PaymentReceipts => ({ id, status: 'paid' });

function buildCharge(id: string): IGetChargesByIdsResult {
  return { id, user_description: `charge ${id}` } as IGetChargesByIdsResult;
}

function buildInjector() {
  let generated = 0;
  const generateCharge = vi.fn(async () => ({ id: `new-charge-${++generated}` }));
  const chargesProvider = {
    generateCharge,
    getChargeByIdLoader: { loadMany: async (ids: string[]) => ids.map(buildCharge) },
  };
  const providers = new Map<unknown, unknown>([
    [ChargesProvider, chargesProvider],
    [AdminContextProvider, { getVerifiedAdminContext: async () => ({ ownerId: 'owner-1' }) }],
  ]);
  const injector = { get: (token: unknown) => providers.get(token) } as unknown as Injector;
  return { injector, generateCharge };
}

describe('syncDeelDocuments', () => {
  beforeEach(() => {
    vi.mocked(fetchReceipts).mockReset().mockResolvedValue([]);
    vi.mocked(fetchPaymentBreakdowns).mockReset().mockResolvedValue([]);
    // a new charge comes from the insert's own transaction
    let inserted = 0;
    vi.mocked(insertDeelInvoiceRecord)
      .mockReset()
      .mockImplementation(async (_injector, invoiceMatch, target) => ({
        documentId: `document-${invoiceMatch.id}`,
        chargeId: 'chargeId' in target ? target.chargeId : `inserted-charge-${++inserted}`,
        isNewCharge: !('chargeId' in target),
        linkedExistingDocument: false,
      }));
    vi.mocked(updateDeelInvoiceRecord).mockReset();
    vi.mocked(deleteChargesIfEmpty).mockReset().mockResolvedValue([]);
    vi.mocked(getChargeMatchesForPayments).mockReset().mockResolvedValue({
      receiptChargeMap: new Map(),
      invoiceChargeMap: new Map(),
      newReceipts: [],
    });
  });

  it('skips the Deel API when there are no new or unmatched invoices', async () => {
    vi.mocked(fetchAndFilterInvoices).mockResolvedValue({
      newInvoices: [],
      unmatchedExistingInvoices: [],
    });
    const { injector } = buildInjector();

    await expect(syncDeelDocuments(injector)).resolves.toEqual({ charges: [] });
    expect(fetchReceipts).not.toHaveBeenCalled();
  });

  it('reports which charges were created and how many invoices each got', async () => {
    vi.mocked(fetchAndFilterInvoices).mockResolvedValue({
      newInvoices: [invoice('a'), invoice('b'), invoice('c'), invoice('d')],
      unmatchedExistingInvoices: [invoice('e')],
    });
    vi.mocked(fetchReceipts).mockResolvedValue([receipt('r-new')]);
    vi.mocked(matchInvoicesWithPayments).mockResolvedValue({
      // a, b: paid by a receipt already linked to a charge; c: paid by a new receipt;
      // e: an existing unmatched invoice that is now matched
      matches: [match('a', 'r-old'), match('b', 'r-old'), match('c', 'r-new'), match('e', 'r-old')],
      // d: not paid yet
      unmatched: [invoice('d')],
    });
    vi.mocked(getChargeMatchesForPayments).mockResolvedValue({
      receiptChargeMap: new Map([['r-old', 'existing-charge']]),
      invoiceChargeMap: new Map(),
      newReceipts: [receipt('r-new')],
    });
    const { injector, generateCharge } = buildInjector();

    const { charges } = await syncDeelDocuments(injector);

    expect(
      charges.map(({ charge, isNew, invoiceCount }) => [charge.id, isNew, invoiceCount]),
    ).toEqual([
      ['inserted-charge-1', true, 1], // invoice d
      ['existing-charge', false, 3], // invoices a, b, e
      ['inserted-charge-2', true, 1], // invoice c
    ]);
    // new charges are created with the invoice that needs them, in its transaction
    expect(generateCharge).not.toHaveBeenCalled();
    expect(insertDeelInvoiceRecord).toHaveBeenCalledWith(injector, invoice('d'), {
      newCharge: { userDescription: 'Deel invoice INV-d' },
    });
    expect(insertDeelInvoiceRecord).toHaveBeenCalledWith(injector, match('c', 'r-new'), {
      newCharge: { userDescription: 'Deel payment for Dana' },
    });
    // the new receipt's charge is described by the workers of the invoices it paid
    expect(getReceiptContractIds).toHaveBeenCalledWith(expect.any(Array), 'r-new');
    expect(getDeelChargeDescription).toHaveBeenCalledWith(injector, ['contract-c']);
    expect(updateDeelInvoiceRecord).toHaveBeenCalledTimes(1);
    expect(insertDeelInvoiceRecord).toHaveBeenCalledTimes(4);
  });

  it("puts a new receipt's invoices on the one charge the first of them created", async () => {
    vi.mocked(fetchAndFilterInvoices).mockResolvedValue({
      newInvoices: [invoice('a'), invoice('b')],
      unmatchedExistingInvoices: [],
    });
    vi.mocked(fetchReceipts).mockResolvedValue([receipt('r-new')]);
    vi.mocked(matchInvoicesWithPayments).mockResolvedValue({
      matches: [match('a', 'r-new'), match('b', 'r-new')],
      unmatched: [],
    });
    vi.mocked(getChargeMatchesForPayments).mockResolvedValue({
      receiptChargeMap: new Map(),
      invoiceChargeMap: new Map(),
      newReceipts: [receipt('r-new')],
    });
    const { injector } = buildInjector();

    const { charges } = await syncDeelDocuments(injector);

    expect(insertDeelInvoiceRecord).toHaveBeenNthCalledWith(2, injector, match('b', 'r-new'), {
      chargeId: 'inserted-charge-1',
    });
    expect(
      charges.map(({ charge, isNew, invoiceCount }) => [charge.id, isNew, invoiceCount]),
    ).toEqual([['inserted-charge-1', true, 2]]);
  });

  it("joins a receipt's invoices to the charge of a document an earlier sync left behind", async () => {
    vi.mocked(fetchAndFilterInvoices).mockResolvedValue({
      newInvoices: [invoice('a'), invoice('b')],
      unmatchedExistingInvoices: [],
    });
    vi.mocked(fetchReceipts).mockResolvedValue([receipt('r-new')]);
    vi.mocked(matchInvoicesWithPayments).mockResolvedValue({
      matches: [match('a', 'r-new'), match('b', 'r-new')],
      unmatched: [],
    });
    vi.mocked(getChargeMatchesForPayments).mockResolvedValue({
      receiptChargeMap: new Map(),
      invoiceChargeMap: new Map(),
      newReceipts: [receipt('r-new')],
    });
    // invoice a already has a document, on the charge the failed sync created
    vi.mocked(insertDeelInvoiceRecord).mockResolvedValueOnce({
      documentId: 'document-a',
      chargeId: 'earlier-charge',
      isNewCharge: false,
      linkedExistingDocument: true,
    });
    const { injector } = buildInjector();

    const { charges } = await syncDeelDocuments(injector);

    expect(insertDeelInvoiceRecord).toHaveBeenNthCalledWith(2, injector, match('b', 'r-new'), {
      chargeId: 'earlier-charge',
    });
    expect(
      charges.map(({ charge, isNew, invoiceCount }) => [charge.id, isNew, invoiceCount]),
    ).toEqual([['earlier-charge', false, 2]]);
  });

  it('reuses the charge an unmatched invoice is already mapped to', async () => {
    vi.mocked(fetchAndFilterInvoices).mockResolvedValue({
      newInvoices: [invoice('f')],
      unmatchedExistingInvoices: [],
    });
    vi.mocked(matchInvoicesWithPayments).mockResolvedValue({
      matches: [],
      unmatched: [invoice('f')],
    });
    vi.mocked(getChargeMatchesForPayments).mockResolvedValue({
      receiptChargeMap: new Map(),
      invoiceChargeMap: new Map([['f', 'mapped-charge']]),
      newReceipts: [],
    });
    const { injector, generateCharge } = buildInjector();

    const { charges } = await syncDeelDocuments(injector);

    expect(
      charges.map(({ charge, isNew, invoiceCount }) => [charge.id, isNew, invoiceCount]),
    ).toEqual([['mapped-charge', false, 1]]);
    expect(generateCharge).not.toHaveBeenCalled();
    expect(insertDeelInvoiceRecord).toHaveBeenCalledWith(injector, invoice('f'), {
      chargeId: 'mapped-charge',
    });
  });

  it('leaves out charges deleted as empty', async () => {
    vi.mocked(fetchAndFilterInvoices).mockResolvedValue({
      newInvoices: [invoice('a'), invoice('b')],
      unmatchedExistingInvoices: [],
    });
    vi.mocked(matchInvoicesWithPayments).mockResolvedValue({
      matches: [],
      unmatched: [invoice('a'), invoice('b')],
    });
    vi.mocked(deleteChargesIfEmpty).mockResolvedValue(['inserted-charge-1']);
    const { injector } = buildInjector();

    const { charges } = await syncDeelDocuments(injector);

    expect(deleteChargesIfEmpty).toHaveBeenCalledWith(
      ['inserted-charge-1', 'inserted-charge-2'],
      injector,
    );
    expect(charges.map(({ charge }) => charge.id)).toEqual(['inserted-charge-2']);
  });

  it('does not create a charge for an already-recorded invoice that is still unmatched', async () => {
    vi.mocked(fetchAndFilterInvoices).mockResolvedValue({
      newInvoices: [],
      unmatchedExistingInvoices: [invoice('e')],
    });
    vi.mocked(matchInvoicesWithPayments).mockResolvedValue({
      matches: [],
      unmatched: [invoice('e')],
    });
    const { injector, generateCharge } = buildInjector();

    await expect(syncDeelDocuments(injector)).resolves.toEqual({ charges: [] });
    expect(generateCharge).not.toHaveBeenCalled();
    expect(insertDeelInvoiceRecord).not.toHaveBeenCalled();
  });
});
