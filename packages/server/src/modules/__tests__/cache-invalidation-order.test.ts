import { describe, expect, it, vi } from 'vitest';
import type { AdminContextProvider } from '../admin-context/providers/admin-context.provider.js';
import { BankDepositsProvider } from '../bank-deposits/providers/bank-deposits.provider.js';
import { DeelContractsProvider } from '../deel/providers/deel-contracts.provider.js';
import { DeelInvoicesProvider } from '../deel/providers/deel-invoices.provider.js';
import { DepreciationCategoriesProvider } from '../depreciation/providers/depreciation-categories.provider.js';
import { DepreciationDisposalsProvider } from '../depreciation/providers/depreciation-disposals.provider.js';
import { DepreciationProvider } from '../depreciation/providers/depreciation.provider.js';
import { IssuedDocumentsProvider } from '../documents/providers/issued-documents.provider.js';
import { CryptoExchangeProvider } from '../exchange-rates/providers/crypto-exchange.provider.js';
import { UnbalancedBusinessesProvider } from '../ledger/providers/unbalanced-businesses.provider.js';
import { LeaveBalancesProvider } from '../salaries/providers/leave-balances.provider.js';
import { SalariesProvider } from '../salaries/providers/salaries.provider.js';
import { SortCodesProvider } from '../sort-codes/providers/sort-codes.provider.js';

const OWNER_ID = '00000000-0000-4000-8000-0000000000b1';
const CHARGE_ID = '00000000-0000-4000-8000-0000000000c1';
const DOCUMENT_ID = '00000000-0000-4000-8000-0000000000d1';

const adminContextProvider = {
  getVerifiedAdminContext: vi.fn(async () => ({ ownerId: OWNER_ID })),
} as unknown as AdminContextProvider;

function makeDb(
  order: string[],
  options: { writeRows?: unknown[]; writePattern?: RegExp } = {},
) {
  let release!: () => void;
  const gate = new Promise<void>(resolve => {
    release = resolve;
  });
  const writePattern = options.writePattern ?? /\b(INSERT|UPDATE|DELETE)\b/i;
  const query = vi.fn(async (text: string) => {
    if (writePattern.test(text)) {
      order.push('write-start');
      await gate;
      order.push('write-end');
      const rows = options.writeRows ?? [];
      return { rows, rowCount: rows.length };
    }
    return { rows: [], rowCount: 0 };
  });
  const client = { query };
  const db = {
    query,
    transaction: vi.fn(async (fn: (c: typeof client) => Promise<unknown>) => fn(client)),
  };
  return { db: db as never, release };
}

async function expectWriteBeforeCacheClear(
  order: string[],
  release: () => void,
  pending: Promise<unknown>,
) {
  await vi.waitFor(() => expect(order).toContain('write-start'));
  expect(order).not.toContain('clear');
  release();
  await pending;
  const writeEnd = order.indexOf('write-end');
  const firstClear = order.indexOf('clear');
  expect(writeEnd).toBeGreaterThanOrEqual(0);
  expect(firstClear).toBeGreaterThan(writeEnd);
}

function spyClearCache(provider: { clearCache(): void }, order: string[]) {
  vi.spyOn(provider, 'clearCache').mockImplementation(() => {
    order.push('clear');
  });
}

describe('#4868 — remaining providers invalidate caches after the write', () => {
  it('IssuedDocumentsProvider clears after update, delete and insert', async () => {
    const order: string[] = [];
    const clear = vi.fn(() => {
      order.push('clear');
    });
    const update = makeDb(order);
    const updateProvider = new IssuedDocumentsProvider(update.db, adminContextProvider);
    vi.spyOn(updateProvider, 'invalidateById').mockImplementation(clear);
    const pendingUpdate = updateProvider.updateIssuedDocument({
      documentId: DOCUMENT_ID,
      status: 'CLOSED',
    } as never);
    await expectWriteBeforeCacheClear(order, update.release, pendingUpdate);

    order.length = 0;
    const deleteRun = makeDb(order);
    const deleteProvider = new IssuedDocumentsProvider(deleteRun.db, adminContextProvider);
    vi.spyOn(deleteProvider, 'invalidateById').mockImplementation(clear);
    const pendingDelete = deleteProvider.deleteIssuedDocument({
      documentId: DOCUMENT_ID,
    } as never);
    await expectWriteBeforeCacheClear(order, deleteRun.release, pendingDelete);

    order.length = 0;
    const insertRun = makeDb(order, {
      writeRows: [{ id: 'issued-1', external_id: 'ext-1' }],
    });
    const insertProvider = new IssuedDocumentsProvider(insertRun.db, adminContextProvider);
    vi.spyOn(insertProvider, 'invalidateById').mockImplementation(clear);
    const pendingInsert = insertProvider.insertIssuedDocuments({
      issuedDocuments: [{ id: 'issued-1' }],
    } as never);
    await expectWriteBeforeCacheClear(order, insertRun.release, pendingInsert);
  });

  it('DepreciationProvider, disposals and categories clear after writes', async () => {
    const cases: Array<{
      create: (db: never) => { clearCache(): void };
      run: (provider: never) => Promise<unknown>;
    }> = [
      {
        create: db => new DepreciationProvider(db, adminContextProvider),
        run: provider =>
          (provider as DepreciationProvider).updateDepreciationRecord({
            id: 'dep-1',
          } as never),
      },
      {
        create: db => new DepreciationProvider(db, adminContextProvider),
        run: provider =>
          (provider as DepreciationProvider).deleteDepreciationRecord({
            id: 'dep-1',
          } as never),
      },
      {
        create: db => new DepreciationDisposalsProvider(db, adminContextProvider),
        run: provider =>
          (provider as DepreciationDisposalsProvider).updateDisposal({
            id: 'disp-1',
          } as never),
      },
      {
        create: db => new DepreciationDisposalsProvider(db, adminContextProvider),
        run: provider =>
          (provider as DepreciationDisposalsProvider).deleteDisposal({
            id: 'disp-1',
          } as never),
      },
      {
        create: db => new DepreciationCategoriesProvider(db),
        run: provider =>
          (provider as DepreciationCategoriesProvider).updateDepreciationCategory({
            id: 'cat-1',
          } as never),
      },
      {
        create: db => new DepreciationCategoriesProvider(db),
        run: provider =>
          (provider as DepreciationCategoriesProvider).deleteDepreciationCategory({
            id: 'cat-1',
          } as never),
      },
    ];

    for (const testCase of cases) {
      const order: string[] = [];
      const { db, release } = makeDb(order);
      const provider = testCase.create(db);
      spyClearCache(provider, order);
      const pending = testCase.run(provider as never);
      await expectWriteBeforeCacheClear(order, release, pending);
    }
  });

  it('BankDepositsProvider and SortCodesProvider clear after inserts', async () => {
    const bankOrder: string[] = [];
    const bank = makeDb(bankOrder);
    const bankProvider = new BankDepositsProvider(bank.db, adminContextProvider);
    spyClearCache(bankProvider, bankOrder);
    const bankPending = bankProvider.insertBankDeposit({
      name: 'deposit',
      currency: 'ILS',
    } as never);
    await expectWriteBeforeCacheClear(bankOrder, bank.release, bankPending);

    const sortOrder: string[] = [];
    const sort = makeDb(sortOrder);
    const sortProvider = new SortCodesProvider(sort.db, adminContextProvider);
    spyClearCache(sortProvider, sortOrder);
    const sortPending = sortProvider.addSortCode({
      key: 1,
      ownerId: OWNER_ID,
      name: 'code',
    } as never);
    await expectWriteBeforeCacheClear(sortOrder, sort.release, sortPending);
  });

  it('SalariesProvider and LeaveBalancesProvider clear after writes', async () => {
    const salaryOrder: string[] = [];
    const salary = makeDb(salaryOrder);
    const salaryProvider = new SalariesProvider(salary.db, adminContextProvider);
    spyClearCache(salaryProvider, salaryOrder);
    const salaryPending = salaryProvider.updateSalaryRecord({
      month: '2026-01',
      employeeId: 'emp-1',
    } as never);
    await expectWriteBeforeCacheClear(salaryOrder, salary.release, salaryPending);

    const balanceOrder: string[] = [];
    const balance = makeDb(balanceOrder);
    const balanceProvider = new LeaveBalancesProvider(balance.db);
    spyClearCache(balanceProvider, balanceOrder);
    const balancePending = balanceProvider.upsertLeaveBalance({
      ownerId: OWNER_ID,
      employeeId: 'emp-1',
      asOfMonth: '2026-01',
    } as never);
    await expectWriteBeforeCacheClear(balanceOrder, balance.release, balancePending);
  });

  it('UnbalancedBusinessesProvider invalidates after writes', async () => {
    const order: string[] = [];
    const { db, release } = makeDb(order);
    const provider = new UnbalancedBusinessesProvider(db, adminContextProvider);
    vi.spyOn(provider, 'invalidateByChargeId').mockImplementation(() => {
      order.push('clear');
    });
    const pending = provider.updateChargeUnbalancedBusiness({
      chargeId: CHARGE_ID,
      businessId: 'biz-1',
    } as never);
    await expectWriteBeforeCacheClear(order, release, pending);
  });

  it('Deel providers and crypto rates clear after writes', async () => {
    const invoicesOrder: string[] = [];
    const invoices = makeDb(invoicesOrder);
    const invoicesProvider = new DeelInvoicesProvider(invoices.db, adminContextProvider);
    vi.spyOn(invoicesProvider.getInvoicesByIdLoader, 'clear').mockImplementation(() => {
      invoicesOrder.push('clear');
    });
    const invoicesPending = invoicesProvider.updateDeelInvoiceRecords({
      id: 'deel-inv-1',
    } as never);
    await expectWriteBeforeCacheClear(invoicesOrder, invoices.release, invoicesPending);

    const contractsOrder: string[] = [];
    const contracts = makeDb(contractsOrder);
    const contractsProvider = new DeelContractsProvider(contracts.db, adminContextProvider);
    const clearContractLoader = vi.fn(() => {
      contractsOrder.push('clear');
    });
    vi.spyOn(contractsProvider.getEmployeeIDByContractIdLoader, 'clear').mockImplementation(
      clearContractLoader,
    );
    vi.spyOn(contractsProvider.getEmployeeByContractIdLoader, 'clear').mockImplementation(
      clearContractLoader,
    );
    const contractsPending = contractsProvider.insertDeelContract({
      contractId: 'contract-1',
    } as never);
    await expectWriteBeforeCacheClear(contractsOrder, contracts.release, contractsPending);

    const ratesOrder: string[] = [];
    const rates = makeDb(ratesOrder);
    const cryptoProvider = new CryptoExchangeProvider(rates.db, adminContextProvider, {} as never);
    spyClearCache(cryptoProvider, ratesOrder);
    const addRates = (
      cryptoProvider as unknown as {
        addRates(rates: unknown[]): Promise<unknown>;
      }
    ).addRates.bind(cryptoProvider);
    const ratesPending = addRates([{ date: new Date(), currency: 'BTC', value: 1 }]);
    await expectWriteBeforeCacheClear(ratesOrder, rates.release, ratesPending);
  });
});
