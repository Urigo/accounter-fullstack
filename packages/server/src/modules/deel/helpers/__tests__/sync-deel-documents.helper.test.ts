import type { Injector } from 'graphql-modules';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { degradeChargesAccountantApproval } from '../../../accountant-approval/helpers/degrade-charges.helper.js';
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
  insertDeelInvoiceRecord,
  matchInvoicesWithPayments,
  refreshDeelInvoiceRecord,
  updateDeelInvoiceRecord,
  validateContracts,
  type ChangedDeelInvoice,
  type DeelInvoiceMatch,
} from '../deel.helper.js';
import { syncDeelDocuments } from '../sync-deel-documents.helper.js';

vi.mock('../deel.helper.js', () => ({
  createDeelInvoiceMatchFromUnmatchedInvoice: vi.fn((invoice: Invoice) => invoice),
  fetchAndFilterInvoices: vi.fn(),
  fetchPaymentBreakdowns: vi.fn(),
  fetchReceipts: vi.fn(),
  getChargeMatchesForPayments: vi.fn(),
  getContractsFromPaymentBreakdowns: vi.fn(() => new Map()),
  getDeelBusinessId: vi.fn(async () => 'business-deel'),
  getDeelChargeDescription: vi.fn(() => 'Deel Nov 2025 USD payroll — Dana · REC-0001'),
  insertDeelInvoiceRecord: vi.fn(),
  matchInvoicesWithPayments: vi.fn(),
  refreshDeelInvoiceRecord: vi.fn(),
  updateDeelInvoiceRecord: vi.fn(),
  validateContracts: vi.fn(),
}));
vi.mock('../../../charges/helpers/delete-empty-charges.helper.js', () => ({
  deleteChargesIfEmpty: vi.fn(),
}));
vi.mock('../../../accountant-approval/helpers/degrade-charges.helper.js', () => ({
  degradeChargesAccountantApproval: vi.fn(),
}));

const invoice = (id: string) => ({ id, label: `INV-${id}` }) as Invoice;
const match = (id: string, receiptId: string) =>
  ({ id, label: `INV-${id}`, breakdown_receipt_id: receiptId }) as DeelInvoiceMatch;
const receipt = (id: string): PaymentReceipts => ({ id, status: 'paid' });
const changed = (id: string) =>
  ({ invoice: invoice(id), record: { id, document_id: `document-${id}` } }) as ChangedDeelInvoice;

function buildCharge(id: string): IGetChargesByIdsResult {
  return { id, user_description: `charge ${id}` } as IGetChargesByIdsResult;
}

function buildInjector() {
  const generateCharge = vi.fn();
  const chargesProvider = {
    generateCharge,
    getChargeByIdLoader: { loadMany: async (ids: string[]) => ids.map(buildCharge) },
  };
  const providers = new Map<unknown, unknown>([[ChargesProvider, chargesProvider]]);
  const injector = { get: (token: unknown) => providers.get(token) } as unknown as Injector;
  return { injector, generateCharge };
}

describe('syncDeelDocuments', () => {
  beforeEach(() => {
    vi.mocked(fetchReceipts).mockReset().mockResolvedValue([]);
    vi.mocked(fetchPaymentBreakdowns).mockReset().mockResolvedValue([]);
    // a new charge comes from the write's own transaction
    let createdCharges = 0;
    vi.mocked(insertDeelInvoiceRecord)
      .mockReset()
      .mockImplementation(async (_injector, invoiceMatch, target) => ({
        documentId: `document-${invoiceMatch.id}`,
        chargeId: 'chargeId' in target ? target.chargeId : `inserted-charge-${++createdCharges}`,
        isNewCharge: !('chargeId' in target),
        linkedExistingDocument: false,
      }));
    // a recorded unmatched invoice's document sits on its own "Deel invoice" charge
    vi.mocked(updateDeelInvoiceRecord)
      .mockReset()
      .mockImplementation(async (_injector, invoiceMatch, target) => ({
        chargeId: 'chargeId' in target ? target.chargeId : `inserted-charge-${++createdCharges}`,
        formerChargeId: `unmatched-charge-${invoiceMatch.id}`,
        isNewCharge: !('chargeId' in target),
      }));
    // a refreshed invoice's document sits on its own charge
    vi.mocked(refreshDeelInvoiceRecord)
      .mockReset()
      .mockImplementation(async (_injector, { invoice: { id } }) => ({
        chargeId: `refreshed-charge-${id}`,
        documentChanged: true,
      }));
    vi.mocked(deleteChargesIfEmpty).mockReset().mockResolvedValue([]);
    vi.mocked(degradeChargesAccountantApproval).mockReset().mockResolvedValue(new Map());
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
      changedInvoices: [],
    });
    const { injector } = buildInjector();

    await expect(syncDeelDocuments(injector)).resolves.toEqual({ charges: [] });
    expect(fetchReceipts).not.toHaveBeenCalled();
  });

  it('reports which charges were created and how many invoices each got', async () => {
    vi.mocked(fetchAndFilterInvoices).mockResolvedValue({
      newInvoices: [invoice('a'), invoice('b'), invoice('c'), invoice('d')],
      unmatchedExistingInvoices: [invoice('e')],
      changedInvoices: [],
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
    // new charges are created with the invoice that needs them, in its transaction; documents
    // and contracts go to the tenant's Deel business
    expect(generateCharge).not.toHaveBeenCalled();
    expect(insertDeelInvoiceRecord).toHaveBeenCalledWith(
      injector,
      invoice('d'),
      { newCharge: { userDescription: 'Deel invoice INV-d' } },
      'business-deel',
    );
    expect(insertDeelInvoiceRecord).toHaveBeenCalledWith(
      injector,
      match('c', 'r-new'),
      { newCharge: { userDescription: 'Deel Nov 2025 USD payroll — Dana · REC-0001' } },
      'business-deel',
    );
    expect(validateContracts).toHaveBeenCalledWith(expect.any(Map), injector, 'business-deel');
    // the new receipt's charge is described from its breakdown and the invoices of this run
    expect(getDeelChargeDescription).toHaveBeenCalledWith(receipt('r-new'), expect.any(Array), [
      invoice('a'),
      invoice('b'),
      invoice('c'),
      invoice('d'),
      invoice('e'),
    ]);
    expect(updateDeelInvoiceRecord).toHaveBeenCalledWith(injector, match('e', 'r-old'), {
      chargeId: 'existing-charge',
    });
    expect(insertDeelInvoiceRecord).toHaveBeenCalledTimes(4);
    // invoice e's document left its own charge, which is checked for emptiness too
    expect(deleteChargesIfEmpty).toHaveBeenCalledWith(
      ['inserted-charge-1', 'existing-charge', 'inserted-charge-2', 'unmatched-charge-e'],
      injector,
    );
    // the existing charges whose documents changed are re-flagged; new charges need not be
    expect(degradeChargesAccountantApproval).toHaveBeenCalledWith(injector, [
      'existing-charge',
      'unmatched-charge-e',
    ]);
  });

  it('deletes the charge a moved document left empty, and reports the fresh state of the charges it re-flags', async () => {
    vi.mocked(fetchAndFilterInvoices).mockResolvedValue({
      newInvoices: [],
      unmatchedExistingInvoices: [invoice('e')],
      changedInvoices: [],
    });
    vi.mocked(matchInvoicesWithPayments).mockResolvedValue({
      matches: [match('e', 'r-old')],
      unmatched: [],
    });
    vi.mocked(getChargeMatchesForPayments).mockResolvedValue({
      receiptChargeMap: new Map([['r-old', 'existing-charge']]),
      invoiceChargeMap: new Map(),
      newReceipts: [],
    });
    vi.mocked(deleteChargesIfEmpty).mockResolvedValue(['unmatched-charge-e']);
    const degraded = { ...buildCharge('existing-charge'), accountant_status: 'PENDING' };
    vi.mocked(degradeChargesAccountantApproval).mockResolvedValue(
      new Map([['existing-charge', degraded as IGetChargesByIdsResult]]),
    );
    const { injector } = buildInjector();

    const { charges } = await syncDeelDocuments(injector);

    expect(deleteChargesIfEmpty).toHaveBeenCalledWith(
      ['existing-charge', 'unmatched-charge-e'],
      injector,
    );
    // the deleted charge is not re-flagged
    expect(degradeChargesAccountantApproval).toHaveBeenCalledWith(injector, ['existing-charge']);
    expect(charges).toEqual([{ charge: degraded, isNew: false, invoiceCount: 1 }]);
  });

  it("moves a recorded invoice's document to a new receipt's charge, created with the move", async () => {
    vi.mocked(fetchAndFilterInvoices).mockResolvedValue({
      newInvoices: [invoice('a')],
      unmatchedExistingInvoices: [invoice('e')],
      changedInvoices: [],
    });
    vi.mocked(fetchReceipts).mockResolvedValue([receipt('r-new')]);
    vi.mocked(matchInvoicesWithPayments).mockResolvedValue({
      matches: [match('e', 'r-new'), match('a', 'r-new')],
      unmatched: [],
    });
    vi.mocked(getChargeMatchesForPayments).mockResolvedValue({
      receiptChargeMap: new Map(),
      invoiceChargeMap: new Map(),
      newReceipts: [receipt('r-new')],
    });
    const { injector, generateCharge } = buildInjector();

    const { charges } = await syncDeelDocuments(injector);

    expect(generateCharge).not.toHaveBeenCalled();
    expect(updateDeelInvoiceRecord).toHaveBeenCalledWith(injector, match('e', 'r-new'), {
      newCharge: { userDescription: 'Deel Nov 2025 USD payroll — Dana · REC-0001' },
    });
    expect(insertDeelInvoiceRecord).toHaveBeenCalledWith(
      injector,
      match('a', 'r-new'),
      { chargeId: 'inserted-charge-1' },
      'business-deel',
    );
    expect(
      charges.map(({ charge, isNew, invoiceCount }) => [charge.id, isNew, invoiceCount]),
    ).toEqual([['inserted-charge-1', true, 2]]);
  });

  it("puts a new receipt's invoices on the one charge the first of them created", async () => {
    vi.mocked(fetchAndFilterInvoices).mockResolvedValue({
      newInvoices: [invoice('a'), invoice('b')],
      unmatchedExistingInvoices: [],
      changedInvoices: [],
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

    expect(insertDeelInvoiceRecord).toHaveBeenNthCalledWith(
      2,
      injector,
      match('b', 'r-new'),
      { chargeId: 'inserted-charge-1' },
      'business-deel',
    );
    expect(
      charges.map(({ charge, isNew, invoiceCount }) => [charge.id, isNew, invoiceCount]),
    ).toEqual([['inserted-charge-1', true, 2]]);
  });

  it("joins a receipt's invoices to the charge of a document an earlier sync left behind", async () => {
    vi.mocked(fetchAndFilterInvoices).mockResolvedValue({
      newInvoices: [invoice('a'), invoice('b')],
      unmatchedExistingInvoices: [],
      changedInvoices: [],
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

    expect(insertDeelInvoiceRecord).toHaveBeenNthCalledWith(
      2,
      injector,
      match('b', 'r-new'),
      { chargeId: 'earlier-charge' },
      'business-deel',
    );
    expect(
      charges.map(({ charge, isNew, invoiceCount }) => [charge.id, isNew, invoiceCount]),
    ).toEqual([['earlier-charge', false, 2]]);
  });

  it('reuses the charge an unmatched invoice is already mapped to', async () => {
    vi.mocked(fetchAndFilterInvoices).mockResolvedValue({
      newInvoices: [invoice('f')],
      unmatchedExistingInvoices: [],
      changedInvoices: [],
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
    expect(insertDeelInvoiceRecord).toHaveBeenCalledWith(
      injector,
      invoice('f'),
      { chargeId: 'mapped-charge' },
      'business-deel',
    );
  });

  it('leaves out charges deleted as empty', async () => {
    vi.mocked(fetchAndFilterInvoices).mockResolvedValue({
      newInvoices: [invoice('a'), invoice('b')],
      unmatchedExistingInvoices: [],
      changedInvoices: [],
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
      changedInvoices: [],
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

  it('refreshes the recorded invoices Deel changed, and re-flags the charges whose documents changed', async () => {
    vi.mocked(fetchAndFilterInvoices).mockResolvedValue({
      newInvoices: [],
      unmatchedExistingInvoices: [],
      changedInvoices: [changed('g'), changed('h')],
    });
    // h's change stays on its invoice record
    vi.mocked(refreshDeelInvoiceRecord).mockImplementation(async (_injector, { invoice: { id } }) =>
      id === 'g'
        ? { chargeId: 'refreshed-charge-g', documentChanged: true }
        : { chargeId: null, documentChanged: false },
    );
    const degraded = { ...buildCharge('refreshed-charge-g'), accountant_status: 'PENDING' };
    vi.mocked(degradeChargesAccountantApproval).mockResolvedValue(
      new Map([['refreshed-charge-g', degraded as IGetChargesByIdsResult]]),
    );
    const { injector } = buildInjector();

    const { charges } = await syncDeelDocuments(injector);

    expect(refreshDeelInvoiceRecord).toHaveBeenCalledWith(injector, changed('g'));
    expect(refreshDeelInvoiceRecord).toHaveBeenCalledWith(injector, changed('h'));
    // with nothing new or unpaid, no payment is fetched
    expect(fetchReceipts).not.toHaveBeenCalled();
    expect(degradeChargesAccountantApproval).toHaveBeenCalledWith(injector, [
      'refreshed-charge-g',
    ]);
    expect(charges).toEqual([{ charge: degraded, isNew: false, invoiceCount: 1 }]);
  });

  it('reports no charge when a refresh only changes invoice records', async () => {
    vi.mocked(fetchAndFilterInvoices).mockResolvedValue({
      newInvoices: [],
      unmatchedExistingInvoices: [],
      changedInvoices: [changed('h')],
    });
    vi.mocked(refreshDeelInvoiceRecord).mockResolvedValue({
      chargeId: null,
      documentChanged: false,
    });
    const { injector } = buildInjector();

    await expect(syncDeelDocuments(injector)).resolves.toEqual({ charges: [] });
    expect(deleteChargesIfEmpty).not.toHaveBeenCalled();
    expect(degradeChargesAccountantApproval).not.toHaveBeenCalled();
  });

  it('refreshes a changed unpaid invoice before recording its payment', async () => {
    vi.mocked(fetchAndFilterInvoices).mockResolvedValue({
      newInvoices: [],
      unmatchedExistingInvoices: [invoice('e')],
      changedInvoices: [changed('e')],
    });
    vi.mocked(matchInvoicesWithPayments).mockResolvedValue({
      matches: [match('e', 'r-old')],
      unmatched: [],
    });
    vi.mocked(getChargeMatchesForPayments).mockResolvedValue({
      receiptChargeMap: new Map([['r-old', 'existing-charge']]),
      invoiceChargeMap: new Map(),
      newReceipts: [],
    });
    // the refreshed document is the one the payment then moves
    vi.mocked(refreshDeelInvoiceRecord).mockResolvedValue({
      chargeId: 'unmatched-charge-e',
      documentChanged: true,
    });
    vi.mocked(deleteChargesIfEmpty).mockResolvedValue(['unmatched-charge-e']);
    const { injector } = buildInjector();

    const { charges } = await syncDeelDocuments(injector);

    expect(vi.mocked(refreshDeelInvoiceRecord).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(updateDeelInvoiceRecord).mock.invocationCallOrder[0],
    );
    expect(deleteChargesIfEmpty).toHaveBeenCalledWith(
      ['unmatched-charge-e', 'existing-charge', 'unmatched-charge-e'],
      injector,
    );
    expect(
      charges.map(({ charge, isNew, invoiceCount }) => [charge.id, isNew, invoiceCount]),
    ).toEqual([['existing-charge', false, 1]]);
  });
});
