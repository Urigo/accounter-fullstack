import { describe, expect, it, vi } from 'vitest';
import type { Injector } from 'graphql-modules';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import { AuthContextProvider } from '../../../auth/providers/auth-context.provider.js';
import { AuditLogsProvider } from '../../../common/providers/audit-logs.provider.js';
import { BusinessesProvider } from '../../../financial-entities/providers/businesses.provider.js';
import { FinancialEntitiesProvider } from '../../../financial-entities/providers/financial-entities.provider.js';
import { LockedPeriodUseProvider } from '../../../financial-entities/providers/locked-period-use.provider.js';
import { TaxCategoriesProvider } from '../../../financial-entities/providers/tax-categories.provider.js';
import { SortCodesProvider } from '../../../sort-codes/providers/sort-codes.provider.js';
import { adminContextRow } from '../../__tests__/admin-context-row.js';
import {
  mergeSecuritiesContext,
  parseStoredSecuritiesContext,
  serializeSecuritiesContext,
  type SecuritiesContextPatch,
} from '../../helpers/securities-context.helper.js';
import { AdminContextProvider } from '../../providers/admin-context.provider.js';
import { adminContextResolvers } from '../admin-context.resolvers.js';

/*
 * `updateAdminContext` and `updateSecuritiesContext` against the locked years.
 *
 * The reports of a year read some settings by identity (which tax category is the fines one, the
 * donations one, a securities one), as they are now. So a change of one is refused when the tax
 * category it names, or the one it would name, has ledger records in the locked period; every
 * change that is stored is logged with its values before and after.
 *
 * The retained earnings account has to be a balance sheet account, and once a ledger lock is set a
 * chosen account is not replaced. All ids and names are made up.
 */

const OWNER_ID = '0190a1b2-0000-7000-8000-000000000001';
const USER_ID = '0190a1b2-0000-7000-8000-000000000002';
const EQUITY_ID = '0190a1b2-0000-7000-8000-000000000011';
const OTHER_EQUITY_ID = '0190a1b2-0000-7000-8000-000000000012';
const REVENUE_ID = '0190a1b2-0000-7000-8000-000000000013';
const FINES_ID = '0190a1b2-0000-7000-8000-000000000021';
const NEW_FINES_ID = '0190a1b2-0000-7000-8000-000000000022';
const DONATIONS_ID = '0190a1b2-0000-7000-8000-000000000023';
const FEES_ID = '0190a1b2-0000-7000-8000-000000000024';
const NEW_FEES_ID = '0190a1b2-0000-7000-8000-000000000025';
const SALE_GAIN_ID = '0190a1b2-0000-7000-8000-000000000026';
const NEW_SALE_GAIN_ID = '0190a1b2-0000-7000-8000-000000000027';
const DEPRECIATION_ID = '0190a1b2-0000-7000-8000-000000000028';
const PENSION_ID = '0190a1b2-0000-7000-8000-0000000000aa';
const NEW_PENSION_ID = '0190a1b2-0000-7000-8000-0000000000ab';
const LOCAL_DIVIDEND_ID = '0190a1b2-0000-7000-8000-0000000000ac';

const SORT_CODES: Record<string, number> = {
  [EQUITY_ID]: 760,
  [OTHER_EQUITY_ID]: 761,
  [REVENUE_ID]: 800,
};
const NAMES: Record<string, string> = {
  [FINES_ID]: 'Parking fines',
  [NEW_FINES_ID]: 'Fines and penalties',
  [DONATIONS_ID]: 'Donations',
  [SALE_GAIN_ID]: 'Securities gains',
  [PENSION_ID]: 'Pension contributions',
  [LOCAL_DIVIDEND_ID]: 'Local dividends',
};

type Row = Record<string, unknown>;

function makeInjector(options: {
  row?: Row;
  ledgerLock?: string;
  /** the tax categories that have ledger records in the locked period */
  lockedCategories?: string[];
  agentClient?: string;
}) {
  let row: Row = adminContextRow({
    id: OWNER_ID,
    ledger_lock: options.ledgerLock ?? null,
    fine_tax_category_id: FINES_ID,
    fee_tax_category_id: FEES_ID,
    donations_tax_category_id: null,
    pension_fund_expenses_tax_category_id: PENSION_ID,
    retained_earnings_tax_category_id: null,
    accumulated_depreciation_tax_category_id: null,
    securities_context: { taxCategories: { foreignSecuritiesSaleGain: SALE_GAIN_ID } },
    ...options.row,
  });
  const snake = (field: string) => field.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`);
  const adminContextProvider = {
    getVerifiedAdminContext: vi.fn(async () => ({ ownerId: OWNER_ID })),
    getStoredRowForUpdate: vi.fn(async () => row),
    updateAdminContext: vi.fn(async (params: Row) => {
      const next = { ...row };
      for (const [field, value] of Object.entries(params)) {
        if (value != null && field !== 'ownerId') {
          next[snake(field)] = value;
        }
      }
      row = next;
      return { ownerId: OWNER_ID };
    }),
    updateSecuritiesContext: vi.fn(async (patch: SecuritiesContextPatch) => {
      row = {
        ...row,
        securities_context: serializeSecuritiesContext(
          mergeSecuritiesContext(parseStoredSecuritiesContext(row.securities_context), patch),
        ),
      };
      return {
        ownerId: OWNER_ID,
        foreignSecurities: { foreignSecuritiesBusinessId: null, sortCode: null, taxCategories: {} },
      };
    }),
  };
  const getLockedPeriodUse = vi.fn(async (_client: unknown, ids: readonly string[]) =>
    options.ledgerLock
      ? {
          ledgerLock: options.ledgerLock,
          reopenToByEntity: new Map(
            ids
              .filter(id => options.lockedCategories?.includes(id))
              .map(id => [id, '2023-02-28'] as const),
          ),
          earliestFromYearByEntity: new Map<string, number>(),
        }
      : null,
  );
  const log = vi.fn(async () => undefined);
  const ownedTaxCategory = { load: async (id: string) => ({ id, owner_id: OWNER_ID }) };
  const providers = new Map<unknown, unknown>([
    [AdminContextProvider, adminContextProvider],
    [TenantAwareDBClient, { transaction: (fn: (client: unknown) => unknown) => fn({}) }],
    [
      AuthContextProvider,
      {
        getAuthContext: async () => ({
          authType: 'jwt',
          tenant: { businessId: OWNER_ID },
          user: { userId: USER_ID, auth0UserId: 'auth0|made-up' },
        }),
      },
    ],
    [AuditLogsProvider, { log }],
    [LockedPeriodUseProvider, { getLockedPeriodUse }],
    [TaxCategoriesProvider, { taxCategoryByIdLoader: ownedTaxCategory }],
    [BusinessesProvider, { getBusinessByIdLoader: ownedTaxCategory }],
    [SortCodesProvider, { getSortCodesByIdLoader: { load: async () => ({}) } }],
    [
      FinancialEntitiesProvider,
      {
        getFinancialEntityByIdLoader: {
          load: async (id: string) => ({
            id,
            name: NAMES[id] ?? id,
            sort_code: SORT_CODES[id] ?? null,
          }),
        },
      },
    ],
  ]);
  const injector = { get: (token: unknown) => providers.get(token) } as unknown as Injector;
  const request = options.agentClient
    ? new Request('http://localhost/graphql', {
        headers: { 'x-agent-client': options.agentClient },
      })
    : undefined;
  return { context: { injector, request }, adminContextProvider, getLockedPeriodUse, log };
}

type TestContext = ReturnType<typeof makeInjector>['context'];

const updateAdminContext = (context: TestContext, input: Record<string, unknown>) =>
  (
    adminContextResolvers.Mutation!.updateAdminContext as unknown as (
      parent: unknown,
      args: { context: Record<string, unknown> },
      context: TestContext,
    ) => Promise<unknown>
  )({}, { context: { ownerId: OWNER_ID, ...input } }, context);

const updateSecuritiesContext = (
  context: TestContext,
  taxCategoryId: string | null,
  key = 'FOREIGN_SECURITIES_SALE_GAIN',
) =>
  (
    adminContextResolvers.Mutation!.updateSecuritiesContext as unknown as (
      parent: unknown,
      args: { input: Record<string, unknown> },
      context: TestContext,
    ) => Promise<unknown>
  )(
    {},
    { input: { taxCategories: [{ key, taxCategoryId }] } },
    context,
  );

const setRetainedEarnings = (context: TestContext, retainedEarningsTaxCategoryId: string) =>
  updateAdminContext(context, { retainedEarningsTaxCategoryId });

describe('updateAdminContext: a setting the reports of the locked years read', () => {
  it('refuses to replace a category that has ledger records in the locked period', async () => {
    const { context, adminContextProvider, log } = makeInjector({
      ledgerLock: '2024-12-31',
      lockedCategories: [FINES_ID],
    });
    await expect(
      updateAdminContext(context, { fineTaxCategoryId: NEW_FINES_ID }),
    ).rejects.toMatchObject({
      message: expect.stringMatching(
        /^The fines tax category setting cannot be changed: tax category "Parking fines" has ledger records in the locked period \(the ledger is locked until 2024-12-31\)/,
      ),
      extensions: {
        code: 'LEDGER_LOCK_SETTING_ERROR',
        settings: ['fineTaxCategoryId'],
        financialEntityIds: [FINES_ID],
        ledgerLock: '2024-12-31',
      },
    });
    expect(adminContextProvider.updateAdminContext).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
  });

  it('refuses a locked-period category sent in uppercase', async () => {
    const { context, adminContextProvider } = makeInjector({
      ledgerLock: '2024-12-31',
      lockedCategories: [DONATIONS_ID],
    });
    await expect(
      updateAdminContext(context, { donationsTaxCategoryId: DONATIONS_ID.toUpperCase() }),
    ).rejects.toThrow(/^The donations tax category setting cannot be changed/);
    expect(adminContextProvider.updateAdminContext).not.toHaveBeenCalled();
  });

  it('takes the stored category sent in uppercase for no change', async () => {
    const { context, adminContextProvider, getLockedPeriodUse } = makeInjector({
      ledgerLock: '2024-12-31',
      lockedCategories: [FINES_ID],
    });
    await updateAdminContext(context, { fineTaxCategoryId: FINES_ID.toUpperCase() });
    expect(getLockedPeriodUse).not.toHaveBeenCalled();
    expect(adminContextProvider.updateAdminContext).toHaveBeenCalled();
  });

  it('refuses a salary category form 973 reads', async () => {
    const { context, adminContextProvider } = makeInjector({
      ledgerLock: '2024-12-31',
      lockedCategories: [PENSION_ID],
    });
    await expect(
      updateAdminContext(context, { pensionFundExpensesTaxCategoryId: NEW_PENSION_ID }),
    ).rejects.toThrow(
      /^The pension fund expenses tax category setting cannot be changed: tax category "Pension contributions"/,
    );
    expect(adminContextProvider.updateAdminContext).not.toHaveBeenCalled();
  });

  it('names every setting of the request that is in the way', async () => {
    const { context } = makeInjector({
      ledgerLock: '2024-12-31',
      lockedCategories: [FINES_ID, PENSION_ID],
    });
    await expect(
      updateAdminContext(context, {
        fineTaxCategoryId: NEW_FINES_ID,
        pensionFundExpensesTaxCategoryId: NEW_PENSION_ID,
      }),
    ).rejects.toMatchObject({
      message: [
        'The fines tax category setting cannot be changed: tax category "Parking fines" has ledger records in the locked period (the ledger is locked until 2024-12-31).',
        'The pension fund expenses tax category setting cannot be changed: tax category "Pension contributions" has ledger records in the locked period (the ledger is locked until 2024-12-31).',
        'The reports of the locked years are computed from this setting as it is now, so changing it would change years that were already reported. To keep them as they were reported, leave the setting as it is and change the classification of the tax category itself from a tax year on (classificationFromYear), or choose a tax category that has no ledger records in the locked years.',
      ].join('\n'),
      extensions: {
        settings: ['fineTaxCategoryId', 'pensionFundExpensesTaxCategoryId'],
        financialEntityIds: [FINES_ID, PENSION_ID],
      },
    });
  });

  it('says what to do instead', async () => {
    const { context } = makeInjector({ ledgerLock: '2024-12-31', lockedCategories: [FINES_ID] });
    await expect(updateAdminContext(context, { fineTaxCategoryId: NEW_FINES_ID })).rejects.toThrow(
      /change the classification of the tax category itself from a tax year on \(classificationFromYear\), or choose a tax category that has no ledger records in the locked years/,
    );
  });

  it('refuses a new category that has ledger records in the locked period', async () => {
    const { context, adminContextProvider } = makeInjector({
      ledgerLock: '2024-12-31',
      lockedCategories: [NEW_FINES_ID],
    });
    await expect(updateAdminContext(context, { fineTaxCategoryId: NEW_FINES_ID })).rejects.toThrow(
      /tax category "Fines and penalties" has ledger records in the locked period/,
    );
    expect(adminContextProvider.updateAdminContext).not.toHaveBeenCalled();
  });

  it('refuses to set one for the first time on a category the locked period uses', async () => {
    const { context, adminContextProvider } = makeInjector({
      ledgerLock: '2024-12-31',
      lockedCategories: [DONATIONS_ID],
    });
    await expect(
      updateAdminContext(context, { donationsTaxCategoryId: DONATIONS_ID }),
    ).rejects.toThrow(/^The donations tax category setting cannot be changed/);
    expect(adminContextProvider.updateAdminContext).not.toHaveBeenCalled();
  });

  it('refuses an AI agent the same way', async () => {
    const { context, adminContextProvider } = makeInjector({
      ledgerLock: '2024-12-31',
      lockedCategories: [FINES_ID],
      agentClient: 'made-up-agent',
    });
    await expect(updateAdminContext(context, { fineTaxCategoryId: NEW_FINES_ID })).rejects.toThrow(
      /cannot be changed/,
    );
    expect(adminContextProvider.updateAdminContext).not.toHaveBeenCalled();
  });

  it('changes it when neither category has ledger records in the locked period', async () => {
    const { context, adminContextProvider, getLockedPeriodUse } = makeInjector({
      ledgerLock: '2024-12-31',
      lockedCategories: [FEES_ID],
    });
    await updateAdminContext(context, { fineTaxCategoryId: NEW_FINES_ID });
    expect(getLockedPeriodUse).toHaveBeenCalledWith(expect.anything(), [FINES_ID, NEW_FINES_ID]);
    expect(adminContextProvider.updateAdminContext).toHaveBeenCalled();
  });

  it('changes it while there is no ledger lock', async () => {
    const { context, adminContextProvider } = makeInjector({ lockedCategories: [FINES_ID] });
    await updateAdminContext(context, { fineTaxCategoryId: NEW_FINES_ID });
    expect(adminContextProvider.updateAdminContext).toHaveBeenCalled();
  });

  it('accepts the stored category again', async () => {
    const { context, adminContextProvider, getLockedPeriodUse, log } = makeInjector({
      ledgerLock: '2024-12-31',
      lockedCategories: [FINES_ID],
    });
    await updateAdminContext(context, { fineTaxCategoryId: FINES_ID });
    expect(getLockedPeriodUse).not.toHaveBeenCalled();
    expect(adminContextProvider.updateAdminContext).toHaveBeenCalled();
    // nothing changed, so nothing is logged
    expect(log).not.toHaveBeenCalled();
  });

  it('leaves a setting only ledger generation reads alone', async () => {
    const { context, adminContextProvider, getLockedPeriodUse } = makeInjector({
      ledgerLock: '2024-12-31',
      lockedCategories: [FEES_ID, NEW_FEES_ID],
    });
    await updateAdminContext(context, { feeTaxCategoryId: NEW_FEES_ID });
    expect(getLockedPeriodUse).not.toHaveBeenCalled();
    expect(adminContextProvider.updateAdminContext).toHaveBeenCalled();
  });
});

describe('updateSecuritiesContext: a securities tax category the tax computation reads', () => {
  it('refuses to replace one that has ledger records in the locked period', async () => {
    const { context, adminContextProvider } = makeInjector({
      ledgerLock: '2024-12-31',
      lockedCategories: [SALE_GAIN_ID],
    });
    await expect(updateSecuritiesContext(context, NEW_SALE_GAIN_ID)).rejects.toMatchObject({
      message: expect.stringMatching(
        /^The Gain from sale of foreign securities tax category setting cannot be changed: tax category "Securities gains"/,
      ),
      extensions: {
        code: 'LEDGER_LOCK_SETTING_ERROR',
        settings: ['FOREIGN_SECURITIES_SALE_GAIN'],
      },
    });
    expect(adminContextProvider.updateSecuritiesContext).not.toHaveBeenCalled();
  });

  it('refuses to clear one that has ledger records in the locked period', async () => {
    const { context, adminContextProvider } = makeInjector({
      ledgerLock: '2024-12-31',
      lockedCategories: [SALE_GAIN_ID],
    });
    await expect(updateSecuritiesContext(context, null)).rejects.toThrow(/cannot be changed/);
    expect(adminContextProvider.updateSecuritiesContext).not.toHaveBeenCalled();
  });

  it('refuses a local dividend category the semi-annual securities report reads', async () => {
    const { context, adminContextProvider } = makeInjector({
      ledgerLock: '2024-12-31',
      lockedCategories: [LOCAL_DIVIDEND_ID],
    });
    await expect(
      updateSecuritiesContext(context, LOCAL_DIVIDEND_ID, 'LOCAL_DIVIDEND_INCOME'),
    ).rejects.toThrow(/^The Local dividend income tax category setting cannot be changed/);
    expect(adminContextProvider.updateSecuritiesContext).not.toHaveBeenCalled();
  });

  it('refuses a locked-period category sent in uppercase', async () => {
    const { context, adminContextProvider } = makeInjector({
      ledgerLock: '2024-12-31',
      lockedCategories: [LOCAL_DIVIDEND_ID],
    });
    await expect(
      updateSecuritiesContext(context, LOCAL_DIVIDEND_ID.toUpperCase(), 'LOCAL_DIVIDEND_INCOME'),
    ).rejects.toThrow(/cannot be changed/);
    expect(adminContextProvider.updateSecuritiesContext).not.toHaveBeenCalled();
  });

  it('changes it when the locked period uses neither category, and logs the change', async () => {
    const { context, adminContextProvider, log } = makeInjector({ ledgerLock: '2024-12-31' });
    await updateSecuritiesContext(context, NEW_SALE_GAIN_ID);
    expect(adminContextProvider.updateSecuritiesContext).toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'ADMIN_CONTEXT_UPDATED',
        details: expect.objectContaining({
          mutation: 'updateSecuritiesContext',
          changes: {
            'securities.FOREIGN_SECURITIES_SALE_GAIN': { from: SALE_GAIN_ID, to: NEW_SALE_GAIN_ID },
          },
        }),
      }),
      expect.anything(),
    );
  });
});

describe('the audit entry of a settings change', () => {
  it('holds the values before and after and who made the change', async () => {
    const { context, log } = makeInjector({ ledgerLock: '2024-12-31' });
    await updateAdminContext(context, {
      fineTaxCategoryId: NEW_FINES_ID,
      accumulatedDepreciationTaxCategoryId: DEPRECIATION_ID,
    });
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith(
      {
        ownerId: OWNER_ID,
        userId: USER_ID,
        auth0UserId: 'auth0|made-up',
        action: 'ADMIN_CONTEXT_UPDATED',
        entity: 'AdminContext',
        entityId: OWNER_ID,
        details: {
          mutation: 'updateAdminContext',
          changes: {
            fine_tax_category_id: { from: FINES_ID, to: NEW_FINES_ID },
            accumulated_depreciation_tax_category_id: { from: null, to: DEPRECIATION_ID },
          },
          actor: USER_ID,
          authType: 'jwt',
        },
      },
      expect.anything(),
    );
  });

  it('names the agent client of a change an AI agent made', async () => {
    const { context, log } = makeInjector({ agentClient: 'made-up-agent' });
    await updateAdminContext(context, { fineTaxCategoryId: NEW_FINES_ID });
    expect(log).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: USER_ID,
        details: expect.objectContaining({ agentClient: 'made-up-agent' }),
      }),
      expect.anything(),
    );
  });

  it('logs a change of a category a year-end charge is recognised by, without refusing it', async () => {
    const { context, log } = makeInjector({
      ledgerLock: '2024-12-31',
      row: { tax_expenses_tax_category_id: FEES_ID },
      lockedCategories: [FEES_ID],
    });
    await updateAdminContext(context, { taxExpensesTaxCategoryId: NEW_FEES_ID });
    expect(log).toHaveBeenCalledWith(
      expect.objectContaining({
        details: expect.objectContaining({
          changes: { tax_expenses_tax_category_id: { from: FEES_ID, to: NEW_FEES_ID } },
        }),
      }),
      expect.anything(),
    );
  });
});

describe('updateAdminContext: the retained earnings account', () => {
  it('saves a balance sheet tax category', async () => {
    const { context, adminContextProvider } = makeInjector({});
    await setRetainedEarnings(context, EQUITY_ID);
    expect(adminContextProvider.updateAdminContext).toHaveBeenCalledWith(
      expect.objectContaining({ retainedEarningsTaxCategoryId: EQUITY_ID }),
    );
  });

  it('refuses a profit and loss tax category', async () => {
    const { context, adminContextProvider } = makeInjector({});
    await expect(setRetainedEarnings(context, REVENUE_ID)).rejects.toThrow(
      /must be a balance sheet tax category/,
    );
    expect(adminContextProvider.updateAdminContext).not.toHaveBeenCalled();
  });

  it('sets it for the first time under a ledger lock', async () => {
    const { context, adminContextProvider } = makeInjector({ ledgerLock: '2024-12-31' });
    await setRetainedEarnings(context, EQUITY_ID);
    expect(adminContextProvider.updateAdminContext).toHaveBeenCalled();
  });

  it('replaces it while there is no ledger lock', async () => {
    const { context, adminContextProvider } = makeInjector({
      row: { retained_earnings_tax_category_id: EQUITY_ID },
    });
    await setRetainedEarnings(context, OTHER_EQUITY_ID);
    expect(adminContextProvider.updateAdminContext).toHaveBeenCalled();
  });

  it('refuses to replace it under a ledger lock', async () => {
    const { context, adminContextProvider } = makeInjector({
      row: { retained_earnings_tax_category_id: EQUITY_ID },
      ledgerLock: '2024-12-31',
    });
    await expect(setRetainedEarnings(context, OTHER_EQUITY_ID)).rejects.toThrow(
      /cannot be replaced while a ledger lock is set/,
    );
    expect(adminContextProvider.updateAdminContext).not.toHaveBeenCalled();
  });

  it('accepts the same account again under a ledger lock', async () => {
    const { context, adminContextProvider } = makeInjector({
      row: { retained_earnings_tax_category_id: EQUITY_ID },
      ledgerLock: '2024-12-31',
    });
    await setRetainedEarnings(context, EQUITY_ID);
    expect(adminContextProvider.updateAdminContext).toHaveBeenCalled();
  });
});
