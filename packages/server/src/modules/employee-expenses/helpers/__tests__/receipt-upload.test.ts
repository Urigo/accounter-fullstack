import type { Injector } from 'graphql-modules';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EmployeeExpenseInput } from '../../../../__generated__/types.js';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { CloudinaryProvider } from '../../../app-providers/cloudinary.js';
import { transactionOutcomeUnknown } from '../../../app-providers/commit-outcome.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import { uploadToCloudinary } from '../../../documents/helpers/upload.helper.js';
import { EmployeeExpensesProvider } from '../../providers/employee-expenses.provider.js';
import { ExpenseTypesProvider } from '../../providers/expense-types.provider.js';
import { storeReceipt } from '../receipts.helper.js';
import { saveExpense } from '../save-expense.helper.js';

/**
 * A receipt is stored in Cloudinary before the expense's transaction opens, since Cloudinary cannot
 * join it. When storing the expense fails, or reading the receipt fails once it is stored, the
 * stored receipt is deleted.
 */

vi.mock('../../../documents/helpers/upload.helper.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  uploadToCloudinary: vi.fn(),
  releaseDbConnectionForExternalWork: vi.fn(async () => undefined),
}));

const OWNER_ID = 'bb000000-0000-4000-8000-000000000001';
const UPLOAD = { publicId: 'owner/receipt', resourceType: 'image' as const };
const receipt = () => new File(['%PDF-1.7'], 'receipt.pdf', { type: 'application/pdf' });

function setup({ insertError }: { insertError?: Error } = {}) {
  const steps: string[] = [];
  const discardUploads = vi.fn(async () => {
    steps.push('delete receipt');
  });
  const transaction = vi.fn(async (scope: (client: unknown) => Promise<unknown>) => {
    steps.push('begin');
    const result = await scope({ name: 'transaction-client' });
    steps.push('commit');
    return result;
  });
  const insertExpense = vi.fn(async () => {
    steps.push('insert expense');
    if (insertError) {
      throw insertError;
    }
    return 'expense-1';
  });
  const providers = new Map<unknown, unknown>([
    [CloudinaryProvider, { discardUploads }],
    [TenantAwareDBClient, { transaction }],
    [
      AdminContextProvider,
      { getVerifiedAdminContext: async () => ({ ownerId: OWNER_ID, defaultLocalCurrency: 'ILS' }) },
    ],
    [
      ExpenseTypesProvider,
      {
        typeByIdLoader: {
          load: async (id: string) => ({
            id,
            owner_id: OWNER_ID,
            is_active: true,
            scope: 'LOCAL',
            trip_category: null,
            needs_receipt: false,
          }),
        },
      },
    ],
    [
      EmployeeExpensesProvider,
      { insertExpense, requireExpense: async (_owner: string, id: string) => ({ id }) },
    ],
  ]);
  const injector = { get: (token: unknown) => providers.get(token) } as unknown as Injector;
  return { injector, steps, discardUploads };
}

const input = {
  typeId: 'type-1',
  date: '2026-12-01',
  amount: { raw: 100, currency: 'ILS' },
} as unknown as EmployeeExpenseInput;

const save = (injector: Injector) =>
  saveExpense(injector, {
    ownerId: OWNER_ID,
    employeeId: 'employee-1',
    userId: 'user-1',
    input,
    receipt: receipt(),
    submit: false,
    byEmployee: true,
  });

beforeEach(() => {
  vi.mocked(uploadToCloudinary).mockResolvedValue({
    fileUrl: 'https://files.example.com/receipt.pdf',
    imageUrl: 'https://files.example.com/receipt.jpg',
    ...UPLOAD,
  });
});

describe('storeReceipt', () => {
  it('returns the stored file, for the caller to delete when saving fails', async () => {
    const { injector } = setup();

    const stored = await storeReceipt(injector, receipt(), OWNER_ID);

    expect(stored).toMatchObject({ fileUrl: 'https://files.example.com/receipt.pdf', upload: UPLOAD });
    expect(stored.hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('deletes the stored file when reading the receipt fails', async () => {
    const { injector, discardUploads } = setup();
    const unreadable = receipt();
    unreadable.arrayBuffer = () => Promise.reject(new Error('unreadable file'));

    await expect(storeReceipt(injector, unreadable, OWNER_ID)).rejects.toThrow('unreadable file');

    expect(discardUploads).toHaveBeenCalledWith([expect.objectContaining(UPLOAD)]);
  });
});

describe('saveExpense with a receipt', () => {
  it('stores the receipt, then the expense in one transaction', async () => {
    const { injector, steps, discardUploads } = setup();

    await expect(save(injector)).resolves.toEqual({ id: 'expense-1' });

    expect(steps).toEqual(['begin', 'insert expense', 'commit']);
    expect(discardUploads).not.toHaveBeenCalled();
  });

  it('deletes the stored receipt when the expense cannot be saved', async () => {
    const { injector, steps, discardUploads } = setup({ insertError: new Error('insert failed') });

    await expect(save(injector)).rejects.toThrow('insert failed');

    expect(steps).toEqual(['begin', 'insert expense', 'delete receipt']);
    expect(discardUploads).toHaveBeenCalledWith([UPLOAD]);
  });

  it('keeps the stored receipt when the commit may have saved the expense', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { injector, discardUploads } = setup({
      insertError: transactionOutcomeUnknown(new Error('Connection terminated unexpectedly')),
    });

    await expect(save(injector)).rejects.toMatchObject({
      extensions: { code: 'TRANSACTION_OUTCOME_UNKNOWN' },
    });

    expect(discardUploads).not.toHaveBeenCalled();
  });
});
