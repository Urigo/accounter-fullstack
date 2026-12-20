import { GraphQLError, type GraphQLResolveInfo } from 'graphql';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import { getChargeLedgerValidationStatus } from '../../../charges/helpers/ledger-validation-status.helper.js';
import { ChargesProvider } from '../../../charges/providers/charges.provider.js';
import type { IGetChargesByFiltersResult } from '../../../charges/types.js';
import { assertChargesReadyToLock } from '../ledger-lock-preconditions.helper.js';

vi.mock('../../../charges/helpers/ledger-validation-status.helper.js', () => ({
  getChargeLedgerValidationStatus: vi.fn(),
}));

const OWNER_ID = '00000000-0000-0000-0000-0000000000b1';
const INFO = {} as GraphQLResolveInfo;
const day = (date: string) => date as TimelessDateString;

type ChargeRow = IGetChargesByFiltersResult;

function makeCharge(
  id: string,
  {
    minDate = '2025-03-01',
    maxDate = '2025-03-01',
    ledgerCount = '1',
  }: { minDate?: string | null; maxDate?: string | null; ledgerCount?: string } = {},
): ChargeRow {
  return {
    id,
    // marks the row as enriched, as getChargesByFilters returns it
    abs_event_amount: 1,
    ledger_count: ledgerCount,
    documents_min_date: minDate,
    documents_max_date: maxDate,
    transactions_min_debit_timestamp: null,
    transactions_min_event_date: null,
    transactions_max_debit_timestamp: null,
    transactions_max_event_date: null,
    ledger_min_invoice_date: null,
    ledger_min_value_date: null,
    ledger_max_invoice_date: null,
    ledger_max_value_date: null,
  } as unknown as ChargeRow;
}

function makeContext(charges: ChargeRow[]) {
  const getChargesByFilters = vi.fn(async (_filters: Record<string, unknown>) => charges);
  const providers = new Map<unknown, unknown>([
    [ChargesProvider, { getChargesByFilters }],
  ]);
  return {
    getChargesByFilters,
    context: {
      injector: { get: (token: unknown) => providers.get(token) },
    } as unknown as GraphQLModules.ModuleContext,
  };
}

describe('assertChargesReadyToLock', () => {
  beforeEach(() => {
    vi.mocked(getChargeLedgerValidationStatus).mockReset();
    vi.mocked(getChargeLedgerValidationStatus).mockResolvedValue('VALID');
  });

  it('looks at every owner charge whose earliest date is on or before the lock date', async () => {
    const { context, getChargesByFilters } = makeContext([makeCharge('c1')]);

    await assertChargesReadyToLock({
      date: day('2025-12-31'),
      ownerId: OWNER_ID,
      ledgerLock: null,
      context,
      info: INFO,
    });

    expect(getChargesByFilters).toHaveBeenCalledTimes(1);
    expect(getChargesByFilters).toHaveBeenCalledWith(
      expect.objectContaining({ ownerIds: [OWNER_ID], toAnyDate: '2025-12-31' }),
    );
    expect(getChargesByFilters.mock.calls[0]?.[0]).not.toHaveProperty('fromAnyDate');
    expect(getChargesByFilters.mock.calls[0]?.[0]).not.toHaveProperty('toDate');
  });

  it('allows the lock when every charge in the period has a valid stored ledger', async () => {
    const { context } = makeContext([makeCharge('c1'), makeCharge('c2')]);

    await expect(
      assertChargesReadyToLock({
        date: day('2025-12-31'),
        ownerId: OWNER_ID,
        ledgerLock: null,
        context,
        info: INFO,
      }),
    ).resolves.toBeUndefined();
    expect(getChargeLedgerValidationStatus).toHaveBeenCalledTimes(2);
  });

  it('refuses the lock when a charge has pending ledger changes', async () => {
    vi.mocked(getChargeLedgerValidationStatus).mockImplementation(async charge =>
      charge.id === 'c-pending' ? 'DIFF' : 'VALID',
    );
    const { context } = makeContext([
      makeCharge('c-ok'),
      makeCharge('c-pending'),
    ]);

    const result = assertChargesReadyToLock({
      date: day('2025-12-31'),
      ownerId: OWNER_ID,
      ledgerLock: null,
      context,
      info: INFO,
    });

    await expect(result).rejects.toBeInstanceOf(GraphQLError);
    await expect(result).rejects.toThrow(/Cannot lock the ledger up to 2025-12-31/);
    await expect(result).rejects.toThrow(/pending ledger changes: c-pending/);
    await expect(result).rejects.toMatchObject({
      extensions: {
        code: 'LEDGER_LOCK_PRECONDITION_FAILED',
        charges: [{ id: 'c-pending', status: 'DIFF' }],
      },
    });
  });

  it('refuses the lock when a charge has no stored ledger', async () => {
    vi.mocked(getChargeLedgerValidationStatus).mockResolvedValue('DIFF');
    const { context } = makeContext([makeCharge('c-no-ledger', { ledgerCount: '0' })]);

    await expect(
      assertChargesReadyToLock({
        date: day('2025-12-31'),
        ownerId: OWNER_ID,
        ledgerLock: null,
        context,
        info: INFO,
      }),
    ).rejects.toThrow(/no stored ledger: c-no-ledger/);
  });

  it('refuses the lock when a charge ledger is invalid', async () => {
    vi.mocked(getChargeLedgerValidationStatus).mockResolvedValue('INVALID');
    const { context } = makeContext([makeCharge('c-invalid')]);

    await expect(
      assertChargesReadyToLock({
        date: day('2025-12-31'),
        ownerId: OWNER_ID,
        ledgerLock: null,
        context,
        info: INFO,
      }),
    ).rejects.toThrow(/invalid ledger: c-invalid/);
  });

  it('validates a charge that spans the lock date', async () => {
    vi.mocked(getChargeLedgerValidationStatus).mockResolvedValue('DIFF');
    const { context } = makeContext([
      makeCharge('c-spanning', { minDate: '2025-12-20', maxDate: '2026-01-10' }),
    ]);

    await expect(
      assertChargesReadyToLock({
        date: day('2025-12-31'),
        ownerId: OWNER_ID,
        ledgerLock: null,
        context,
        info: INFO,
      }),
    ).rejects.toThrow(/pending ledger changes: c-spanning/);
  });

  it('skips charges wholly inside the period already locked', async () => {
    const { context } = makeContext([
      makeCharge('c-old', { minDate: '2024-06-01', maxDate: '2024-12-31' }),
      makeCharge('c-new', { minDate: '2025-06-01', maxDate: '2025-06-01' }),
    ]);
    vi.mocked(getChargeLedgerValidationStatus).mockImplementation(async charge =>
      charge.id === 'c-old' ? 'DIFF' : 'VALID',
    );

    await expect(
      assertChargesReadyToLock({
        date: day('2025-12-31'),
        ownerId: OWNER_ID,
        ledgerLock: day('2024-12-31'),
        context,
        info: INFO,
      }),
    ).resolves.toBeUndefined();
    expect(getChargeLedgerValidationStatus).toHaveBeenCalledTimes(1);
    expect(getChargeLedgerValidationStatus).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'c-new' }),
      context,
      INFO,
    );
  });

  it('still validates a charge that starts before the current lock and continues after it', async () => {
    vi.mocked(getChargeLedgerValidationStatus).mockResolvedValue('DIFF');
    const { context } = makeContext([
      makeCharge('c-old-spanning', { minDate: '2024-12-20', maxDate: '2025-01-10' }),
    ]);

    await expect(
      assertChargesReadyToLock({
        date: day('2025-12-31'),
        ownerId: OWNER_ID,
        ledgerLock: day('2024-12-31'),
        context,
        info: INFO,
      }),
    ).rejects.toThrow(/pending ledger changes: c-old-spanning/);
  });
});
