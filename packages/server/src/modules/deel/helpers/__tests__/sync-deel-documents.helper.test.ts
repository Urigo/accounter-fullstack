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
  getDeelBookkeepingSettings,
  getDeelChargeDescription,
  insertDeelInvoiceRecord,
  matchInvoicesWithPayments,
  refreshDeelInvoiceRecord,
  updateDeelInvoiceRecord,
  validateContracts,
  type ChangedDeelInvoice,
  type DecoratedPaymentBreakdown,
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
  getDeelBookkeepingSettings: vi.fn(),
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

/** A tenant that has set its Deel business but none of the credits tax categories */
const SETTINGS_WITHOUT_CATEGORIES = {
  deelBusinessId: 'business-deel',
  prepaidCreditsTaxCategoryId: null,
  feesTaxCategoryId: null,
};

describe('syncDeelDocuments', () => {
  beforeEach(() => {
    vi.mocked(getDeelBookkeepingSettings)
      .mockReset()
      .mockResolvedValue(SETTINGS_WITHOUT_CATEGORIES);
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
    // a recorded unmatched invoice's document sits on its own "Deel invoice" charge, still the
    // invoice document the earlier sync made
    vi.mocked(updateDeelInvoiceRecord)
      .mockReset()
      .mockImplementation(async (_injector, invoiceMatch, target, creditsPurchaseEntries = []) => ({
        chargeId: 'chargeId' in target ? target.chargeId : `inserted-charge-${++createdCharges}`,
        formerChargeId: `unmatched-charge-${invoiceMatch.id}`,
        isNewCharge: !('chargeId' in target),
        creditsPurchase:
          invoiceMatch.breakdown_contract_type === 'prepaid_billing'
            ? { booked: creditsPurchaseEntries.length > 0, documentType: 'INVOICE' }
            : null,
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

    await expect(syncDeelDocuments(injector)).resolves.toEqual({ charges: [], bookingIssues: [], notes: [] });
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
      {
        newCharge: {
          userDescription: 'Deel Nov 2025 USD payroll — Dana · REC-0001',
          expenses: [],
        },
      },
      'business-deel',
      [],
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
    expect(updateDeelInvoiceRecord).toHaveBeenCalledWith(
      injector,
      match('e', 'r-old'),
      { chargeId: 'existing-charge' },
      [],
    );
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
    expect(updateDeelInvoiceRecord).toHaveBeenCalledWith(
      injector,
      match('e', 'r-new'),
      {
        newCharge: { userDescription: 'Deel Nov 2025 USD payroll — Dana · REC-0001', expenses: [] },
      },
      [],
    );
    expect(insertDeelInvoiceRecord).toHaveBeenCalledWith(
      injector,
      match('a', 'r-new'),
      { chargeId: 'inserted-charge-1' },
      'business-deel',
      [],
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
      [],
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
      [],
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

    await expect(syncDeelDocuments(injector)).resolves.toEqual({ charges: [], bookingIssues: [], notes: [] });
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

    await expect(syncDeelDocuments(injector)).resolves.toEqual({ charges: [], bookingIssues: [], notes: [] });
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

  describe('credits bookkeeping', () => {
    /** A tenant that has set both credits tax categories on its Deel integration */
    const SETTINGS = {
      deelBusinessId: 'business-deel',
      prepaidCreditsTaxCategoryId: 'category-credits',
      feesTaxCategoryId: 'category-fees',
    };

    /** A prepaid credits purchase, paid in its own currency late on the tenant's March 31st */
    const creditsPurchase = (id: string, receiptId: string) =>
      ({
        ...match(id, receiptId),
        status: 'paid',
        currency: 'USD',
        total: '5000.00',
        issued_at: '2026-03-30T08:00:00.000Z',
        paid_at: '2026-03-31T22:30:00.000Z',
        breakdown_contract_type: 'prepaid_billing',
        breakdown_payment_currency: 'USD',
        breakdown_payment_date: '',
      }) as DeelInvoiceMatch;

    /** A receipt paid wholly from credits, on the tenant's May 1st */
    const receiptPaidFromCredits = (
      id: string,
      prepaidCurrency: string = 'USD',
    ): PaymentReceipts => ({
      id,
      status: 'paid',
      label: `REC-${id}`,
      payment_currency: 'USD',
      paid_at: '2026-04-30T21:15:00.000Z',
      total: '1200.00',
      total_due: '0.00',
      prepaid_billing_credits_used: {
        amount: '1000.00',
        original_amount: '1000.00',
        original_currency: prepaidCurrency,
      },
      deel_granted_credits_used: {
        amount: '200.00',
        original_amount: '200.00',
        original_currency: 'USD',
      },
    });

    const PURCHASE_ENTRY = {
      debtorId: 'category-credits',
      creditorId: 'category-fees',
      amount: 5000,
      currency: 'USD',
      description: 'INV-p: prepaid Deel credits purchase',
      invoiceDate: '2026-04-01',
      valueDate: new Date('2026-03-31T22:30:00.000Z'),
    };
    const PREPAID_CREDITS_ENTRY = {
      debtorId: 'business-deel',
      creditorId: 'category-credits',
      amount: 1000,
      currency: 'USD',
      description: 'REC-r-credits: 1,000.00 USD paid from prepaid credits',
      invoiceDate: '2026-05-01',
      valueDate: new Date('2026-04-30T21:15:00.000Z'),
    };
    const GRANTED_CREDITS_ENTRY = {
      debtorId: 'business-deel',
      creditorId: 'category-credits',
      amount: 200,
      currency: 'USD',
      description: 'REC-r-credits: 200.00 USD paid from Deel granted credits',
      invoiceDate: '2026-05-01',
      valueDate: new Date('2026-04-30T21:15:00.000Z'),
    };

    /** New invoices p (a credits purchase, paid by r-bank) and a (paid from credits by r-credits) */
    function mockNewPurchaseAndReceipt(creditsReceipt = receiptPaidFromCredits('r-credits')) {
      const bankReceipt = receipt('r-bank');
      vi.mocked(fetchAndFilterInvoices).mockResolvedValue({
        newInvoices: [invoice('p'), invoice('a')],
        unmatchedExistingInvoices: [],
        changedInvoices: [],
      });
      vi.mocked(fetchReceipts).mockResolvedValue([bankReceipt, creditsReceipt]);
      vi.mocked(matchInvoicesWithPayments).mockResolvedValue({
        matches: [creditsPurchase('p', 'r-bank'), match('a', 'r-credits')],
        unmatched: [],
      });
      vi.mocked(getChargeMatchesForPayments).mockResolvedValue({
        receiptChargeMap: new Map(),
        invoiceChargeMap: new Map(),
        newReceipts: [bankReceipt, creditsReceipt],
      });
    }

    /** r-credits's payment rows, totalling `total`: its invoices before credits by default */
    function mockCreditsReceiptRows(total = '1200.00') {
      vi.mocked(fetchPaymentBreakdowns).mockResolvedValue([
        { receipt_id: 'r-credits', total_payment_currency: '700.00' },
        { receipt_id: 'r-credits', total_payment_currency: (Number(total) - 700).toFixed(2) },
        { receipt_id: 'r-bank', total_payment_currency: '5000.00' },
      ] as DecoratedPaymentBreakdown[]);
    }

    beforeEach(() => {
      vi.mocked(getDeelBookkeepingSettings).mockResolvedValue(SETTINGS);
      mockCreditsReceiptRows();
    });

    it('books a new credits purchase with its invoice, and the credits a new receipt used with its charge', async () => {
      mockNewPurchaseAndReceipt();
      const { injector } = buildInjector();

      const { bookingIssues } = await syncDeelDocuments(injector);

      expect(insertDeelInvoiceRecord).toHaveBeenCalledWith(
        injector,
        creditsPurchase('p', 'r-bank'),
        { newCharge: { userDescription: expect.any(String), expenses: [] } },
        'business-deel',
        [PURCHASE_ENTRY],
      );
      expect(insertDeelInvoiceRecord).toHaveBeenCalledWith(
        injector,
        match('a', 'r-credits'),
        {
          newCharge: {
            userDescription: expect.any(String),
            expenses: [PREPAID_CREDITS_ENTRY, GRANTED_CREDITS_ENTRY],
          },
        },
        'business-deel',
        [],
      );
      expect(bookingIssues).toEqual([]);
    });

    it('books nothing while the tax categories are not set', async () => {
      vi.mocked(getDeelBookkeepingSettings).mockResolvedValue(SETTINGS_WITHOUT_CATEGORIES);
      mockNewPurchaseAndReceipt();
      const { injector } = buildInjector();

      const { bookingIssues } = await syncDeelDocuments(injector);

      expect(insertDeelInvoiceRecord).toHaveBeenCalledWith(
        injector,
        creditsPurchase('p', 'r-bank'),
        { newCharge: { userDescription: expect.any(String), expenses: [] } },
        'business-deel',
        [],
      );
      expect(insertDeelInvoiceRecord).toHaveBeenCalledWith(
        injector,
        match('a', 'r-credits'),
        { newCharge: { userDescription: expect.any(String), expenses: [] } },
        'business-deel',
        [],
      );
      expect(bookingIssues).toEqual([]);
    });

    it('moves the credits a receipt used to the fees account when its invoices are net of them', async () => {
      mockCreditsReceiptRows('0.00');
      mockNewPurchaseAndReceipt();
      const { injector } = buildInjector();

      const { bookingIssues } = await syncDeelDocuments(injector);

      expect(insertDeelInvoiceRecord).toHaveBeenCalledWith(
        injector,
        match('a', 'r-credits'),
        {
          newCharge: {
            userDescription: expect.any(String),
            expenses: [
              { ...PREPAID_CREDITS_ENTRY, debtorId: 'category-fees' },
              { ...GRANTED_CREDITS_ENTRY, debtorId: 'category-fees' },
            ],
          },
        },
        'business-deel',
        [],
      );
      expect(bookingIssues).toEqual([]);
    });

    it('books no credits purchase without the fees account, and the receipt credits that need none', async () => {
      vi.mocked(getDeelBookkeepingSettings).mockResolvedValue({ ...SETTINGS, feesTaxCategoryId: null });
      mockNewPurchaseAndReceipt();
      const { injector } = buildInjector();

      await syncDeelDocuments(injector);

      expect(insertDeelInvoiceRecord).toHaveBeenCalledWith(
        injector,
        creditsPurchase('p', 'r-bank'),
        { newCharge: { userDescription: expect.any(String), expenses: [] } },
        'business-deel',
        [],
      );
      expect(insertDeelInvoiceRecord).toHaveBeenCalledWith(
        injector,
        match('a', 'r-credits'),
        {
          newCharge: {
            userDescription: expect.any(String),
            expenses: [PREPAID_CREDITS_ENTRY, GRANTED_CREDITS_ENTRY],
          },
        },
        'business-deel',
        [],
      );
    });

    it('notes the new fee invoices of 0 that no receipt pays yet, and asks for no booking by hand', async () => {
      const zeroFee = { ...invoice('f'), billing_type: 'FEE', total: '0.00' } as Invoice;
      const paidFee = { ...invoice('g'), billing_type: 'FEE', total: '450.00' } as Invoice;
      vi.mocked(fetchAndFilterInvoices).mockResolvedValue({
        newInvoices: [zeroFee, paidFee],
        unmatchedExistingInvoices: [],
        changedInvoices: [],
      });
      vi.mocked(matchInvoicesWithPayments).mockResolvedValue({
        matches: [],
        unmatched: [zeroFee, paidFee],
      });
      const { injector } = buildInjector();

      const { bookingIssues, notes } = await syncDeelDocuments(injector);

      expect(bookingIssues).toEqual([]);
      expect(notes).toEqual([
        'INV-f: a fee invoice of 0 that Deel has not issued a receipt for yet. If Deel paid it from prepaid credits, a later sync books those credits once the receipt is issued. Do not book them by hand',
      ]);
    });

    it('reports a new fee invoice of 0 on a receipt an earlier sync recorded, for booking by hand', async () => {
      const zeroFee = { ...invoice('f'), billing_type: 'FEE', total: '0.00' } as Invoice;
      vi.mocked(fetchAndFilterInvoices).mockResolvedValue({
        newInvoices: [zeroFee],
        unmatchedExistingInvoices: [],
        changedInvoices: [],
      });
      vi.mocked(matchInvoicesWithPayments).mockResolvedValue({ matches: [], unmatched: [zeroFee] });
      vi.mocked(getChargeMatchesForPayments).mockResolvedValue({
        receiptChargeMap: new Map([['r-earlier', 'charge-earlier']]),
        invoiceChargeMap: new Map([['f', 'charge-earlier']]),
        newReceipts: [],
      });
      const { injector } = buildInjector();

      const { bookingIssues, notes } = await syncDeelDocuments(injector);

      expect(bookingIssues).toEqual([
        'INV-f: a fee invoice of 0. If Deel paid its fees from prepaid credits, book the fees its PDF shows from the credits account to the fees account by hand',
      ]);
      expect(notes).toEqual([]);
    });

    it('books the credits of a receipt paid from credits alone, and does not report its fee invoices of 0', async () => {
      // Deel reports a total due equal to the total, and payment rows of 0 for its invoices
      const creditsOnly = { ...receiptPaidFromCredits('r-credits'), total_due: '1200.00' };
      mockCreditsReceiptRows('0.00');
      mockNewPurchaseAndReceipt(creditsOnly);
      vi.mocked(fetchAndFilterInvoices).mockResolvedValue({
        newInvoices: [invoice('p'), { ...invoice('a'), billing_type: 'FEE', total: '0.00' }],
        unmatchedExistingInvoices: [],
        changedInvoices: [],
      });
      const { injector } = buildInjector();

      const { bookingIssues } = await syncDeelDocuments(injector);

      expect(insertDeelInvoiceRecord).toHaveBeenCalledWith(
        injector,
        match('a', 'r-credits'),
        {
          newCharge: {
            userDescription: expect.any(String),
            expenses: [
              { ...PREPAID_CREDITS_ENTRY, debtorId: 'category-fees' },
              { ...GRANTED_CREDITS_ENTRY, debtorId: 'category-fees' },
            ],
          },
        },
        'business-deel',
        [],
      );
      expect(bookingIssues).toEqual([]);
    });

    it("reports a fee invoice of 0 when its receipt's credits are not booked", async () => {
      vi.mocked(getDeelBookkeepingSettings).mockResolvedValue(SETTINGS_WITHOUT_CATEGORIES);
      mockCreditsReceiptRows('0.00');
      mockNewPurchaseAndReceipt();
      vi.mocked(fetchAndFilterInvoices).mockResolvedValue({
        newInvoices: [invoice('p'), { ...invoice('a'), billing_type: 'FEE', total: '0.00' }],
        unmatchedExistingInvoices: [],
        changedInvoices: [],
      });
      const { injector } = buildInjector();

      const { bookingIssues } = await syncDeelDocuments(injector);

      expect(bookingIssues).toEqual([
        'INV-a: a fee invoice of 0. If Deel paid its fees from prepaid credits, book the fees its PDF shows from the credits account to the fees account by hand',
      ]);
    });

    it('reports the prepaid credits held in another currency, and books the rest', async () => {
      mockNewPurchaseAndReceipt(receiptPaidFromCredits('r-credits', 'USDC'));
      const { injector } = buildInjector();

      const { bookingIssues } = await syncDeelDocuments(injector);

      expect(insertDeelInvoiceRecord).toHaveBeenCalledWith(
        injector,
        match('a', 'r-credits'),
        {
          newCharge: { userDescription: expect.any(String), expenses: [GRANTED_CREDITS_ENTRY] },
        },
        'business-deel',
        [],
      );
      expect(bookingIssues).toEqual([
        'REC-r-credits: prepaid credits used not booked: they were held in USDC, but the receipt is paid in USD',
      ]);
    });

    it("does not back-fill the charge of a receipt an earlier sync recorded", async () => {
      // a: new, paid from credits by a receipt an earlier sync gave a charge
      vi.mocked(fetchAndFilterInvoices).mockResolvedValue({
        newInvoices: [invoice('a')],
        unmatchedExistingInvoices: [],
        changedInvoices: [],
      });
      vi.mocked(fetchReceipts).mockResolvedValue([receiptPaidFromCredits('r-credits')]);
      vi.mocked(matchInvoicesWithPayments).mockResolvedValue({
        matches: [match('a', 'r-credits')],
        unmatched: [],
      });
      vi.mocked(getChargeMatchesForPayments).mockResolvedValue({
        receiptChargeMap: new Map([['r-credits', 'existing-credits-charge']]),
        invoiceChargeMap: new Map(),
        newReceipts: [],
      });
      const { injector } = buildInjector();

      const { bookingIssues } = await syncDeelDocuments(injector);

      expect(insertDeelInvoiceRecord).toHaveBeenCalledWith(
        injector,
        match('a', 'r-credits'),
        { chargeId: 'existing-credits-charge' },
        'business-deel',
        [],
      );
      // the receipt's credits were its charge's to book
      expect(bookingIssues).toEqual([]);
    });

    describe('a credits purchase an earlier sync recorded before it was paid', () => {
      /** p: recorded unmatched by an earlier sync, now paid by a receipt with a charge */
      function mockPaidRecordedPurchase(purchase = creditsPurchase('p', 'r-old')) {
        vi.mocked(fetchAndFilterInvoices).mockResolvedValue({
          newInvoices: [],
          unmatchedExistingInvoices: [invoice('p')],
          changedInvoices: [],
        });
        vi.mocked(matchInvoicesWithPayments).mockResolvedValue({
          matches: [purchase],
          unmatched: [],
        });
        vi.mocked(getChargeMatchesForPayments).mockResolvedValue({
          receiptChargeMap: new Map([['r-old', 'existing-charge']]),
          invoiceChargeMap: new Map(),
          newReceipts: [],
        });
      }

      it('is booked with its payment while its document is the invoice that sync made', async () => {
        mockPaidRecordedPurchase();
        const { injector } = buildInjector();

        const { charges, bookingIssues } = await syncDeelDocuments(injector);

        expect(updateDeelInvoiceRecord).toHaveBeenCalledWith(
          injector,
          creditsPurchase('p', 'r-old'),
          { chargeId: 'existing-charge' },
          [PURCHASE_ENTRY],
        );
        expect(bookingIssues).toEqual([]);
        // the charge it is booked on is re-flagged for review, once
        expect(degradeChargesAccountantApproval).toHaveBeenCalledTimes(1);
        expect(degradeChargesAccountantApproval).toHaveBeenCalledWith(injector, [
          'existing-charge',
          'unmatched-charge-p',
        ]);
        expect(charges.map(({ charge }) => charge.id)).toEqual(['existing-charge']);
      });

      it.each(['OTHER', 'RECEIPT'])(
        'is reported, not booked, when a person changed its document to %s',
        async documentType => {
          mockPaidRecordedPurchase();
          vi.mocked(updateDeelInvoiceRecord).mockResolvedValue({
            chargeId: 'existing-charge',
            formerChargeId: 'unmatched-charge-p',
            isNewCharge: false,
            creditsPurchase: { booked: false, documentType },
          });
          const { injector } = buildInjector();

          const { bookingIssues } = await syncDeelDocuments(injector);

          expect(bookingIssues).toEqual([
            `INV-p: prepaid Deel credits purchase not booked: its document is ${documentType}, no longer the invoice an earlier sync recorded`,
          ]);
        },
      );

      it('is reported while the prepaid credits tax category is not set', async () => {
        vi.mocked(getDeelBookkeepingSettings).mockResolvedValue({
          ...SETTINGS,
          prepaidCreditsTaxCategoryId: null,
        });
        mockPaidRecordedPurchase();
        const { injector } = buildInjector();

        const { bookingIssues } = await syncDeelDocuments(injector);

        expect(updateDeelInvoiceRecord).toHaveBeenCalledWith(
          injector,
          creditsPurchase('p', 'r-old'),
          { chargeId: 'existing-charge' },
          [],
        );
        expect(bookingIssues).toEqual([
          'INV-p: prepaid Deel credits purchase not booked: the prepaid credits and fees tax categories are not both set; the invoice books it as a fee',
        ]);
      });

      it('is reported when Deel reports what cannot be booked', async () => {
        mockPaidRecordedPurchase({
          ...creditsPurchase('p', 'r-old'),
          breakdown_payment_currency: 'EUR',
        });
        const { injector } = buildInjector();

        const { bookingIssues } = await syncDeelDocuments(injector);

        expect(vi.mocked(updateDeelInvoiceRecord).mock.calls[0][3]).toEqual([]);
        expect(bookingIssues).toEqual([
          'INV-p: prepaid Deel credits purchase not booked: it is invoiced in USD but paid in EUR',
        ]);
      });
    });

    it('reports the entries of an invoice and a receipt whose document an earlier sync left behind', async () => {
      // the credits purchase p and invoice a, paid from credits, already have documents
      mockNewPurchaseAndReceipt();
      vi.mocked(insertDeelInvoiceRecord).mockImplementation(async (_injector, invoiceMatch) => ({
        documentId: `document-${invoiceMatch.id}`,
        chargeId: `earlier-charge-${invoiceMatch.id}`,
        isNewCharge: false,
        linkedExistingDocument: true,
      }));
      const { injector } = buildInjector();

      const { bookingIssues } = await syncDeelDocuments(injector);

      expect(bookingIssues).toEqual([
        'INV-p: prepaid Deel credits purchase not booked: an earlier sync recorded its document',
        "REC-r-credits: 1,000.00 USD paid from prepaid credits not booked: an earlier sync recorded the receipt's charge",
        "REC-r-credits: 200.00 USD paid from Deel granted credits not booked: an earlier sync recorded the receipt's charge",
      ]);
    });

    it('books a receipt\'s credits once, on the charge its first invoice creates', async () => {
      vi.mocked(fetchAndFilterInvoices).mockResolvedValue({
        newInvoices: [invoice('a'), invoice('b')],
        unmatchedExistingInvoices: [],
        changedInvoices: [],
      });
      vi.mocked(fetchReceipts).mockResolvedValue([receiptPaidFromCredits('r-credits')]);
      vi.mocked(matchInvoicesWithPayments).mockResolvedValue({
        matches: [match('a', 'r-credits'), match('b', 'r-credits')],
        unmatched: [],
      });
      vi.mocked(getChargeMatchesForPayments).mockResolvedValue({
        receiptChargeMap: new Map(),
        invoiceChargeMap: new Map(),
        newReceipts: [receiptPaidFromCredits('r-credits')],
      });
      const { injector } = buildInjector();

      const { bookingIssues } = await syncDeelDocuments(injector);

      expect(insertDeelInvoiceRecord).toHaveBeenNthCalledWith(
        1,
        injector,
        match('a', 'r-credits'),
        {
          newCharge: {
            userDescription: expect.any(String),
            expenses: [PREPAID_CREDITS_ENTRY, GRANTED_CREDITS_ENTRY],
          },
        },
        'business-deel',
        [],
      );
      expect(insertDeelInvoiceRecord).toHaveBeenNthCalledWith(
        2,
        injector,
        match('b', 'r-credits'),
        { chargeId: 'inserted-charge-1' },
        'business-deel',
        [],
      );
      expect(bookingIssues).toEqual([]);
    });
  });
});
