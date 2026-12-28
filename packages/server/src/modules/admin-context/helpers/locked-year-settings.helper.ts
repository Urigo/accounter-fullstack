import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { agentClientOf } from '@accounter/yoga-plugin-agent-api';
import type { AdminContextInput, SecuritiesTaxCategoryKey } from '../../../__generated__/types.js';
import { LockedPeriodSettingError } from '../../../shared/errors.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { getActingUserId } from '../../auth/helpers/acting-user.helper.js';
import { AuthContextProvider } from '../../auth/providers/auth-context.provider.js';
import { AuditLogsProvider } from '../../common/providers/audit-logs.provider.js';
import { FinancialEntitiesProvider } from '../../financial-entities/providers/financial-entities.provider.js';
import { LockedPeriodUseProvider } from '../../financial-entities/providers/locked-period-use.provider.js';
import { AdminContextProvider } from '../providers/admin-context.provider.js';
import type { IGetAdminContextsResult } from '../types.js';
import {
  mergeSecuritiesContext,
  parseStoredSecuritiesContext,
  SECURITIES_TAX_CATEGORY_KEYS,
  securitiesTaxCategoryLabel,
  type SecuritiesContext,
  type SecuritiesContextPatch,
} from './securities-context.helper.js';

/*
 * The settings the reports of a year read by identity: "the records of this year that post to the
 * tax category the setting names now". The reports keep no value of them per year, so replacing
 * one recomputes every year, the locked ones too. A change of one of them is refused when the
 * tax category it names, or the one it would name, has ledger records in the locked period.
 *
 * Most other settings are read when a ledger is generated, and a locked record is not generated
 * again, so those change freely. Some settings a report reads are logged and not refused: the
 * categories the year-end charges are recognised by (tax expenses, accumulated depreciation, the
 * reserves, the revaluations; the three depreciation expense categories are refused, since form
 * 6111 reads its book depreciation from them), the exchange rate and fee categories form 973 part B reads, and the bank and
 * card businesses the balance report reads.
 */

type Column = keyof IGetAdminContextsResult;

/** Postgres returns a uuid in lowercase; a request may send one in any case */
const idOf = (id: string | null | undefined): string | null => id?.toLowerCase() ?? null;

const REPORT_READ_SETTINGS = [
  // the tax computation: tax report, tax expenses charge, forms 6111, 1214 and 973
  { column: 'fine_tax_category_id', input: 'fineTaxCategoryId', label: 'fines' },
  {
    column: 'untaxable_gifts_tax_category_id',
    input: 'untaxableGiftsTaxCategoryId',
    label: 'untaxable gifts',
  },
  {
    column: 'salary_excess_expenses_tax_category_id',
    input: 'salaryExcessExpensesTaxCategoryId',
    label: 'salary excess expenses',
  },
  { column: 'donations_tax_category_id', input: 'donationsTaxCategoryId', label: 'donations' },
  // form 6111: the retained earnings code and the dividends distributed in the year
  { column: 'dividend_tax_category_id', input: 'dividendTaxCategoryId', label: 'dividends' },
  // form 6111 lines 120 / 130: book depreciation is the year's ledger total of these three
  {
    column: 'rnd_depreciation_expenses_tax_category_id',
    input: 'rndDepreciationExpensesTaxCategoryId',
    label: 'R&D depreciation expenses',
  },
  {
    column: 'gnm_depreciation_expenses_tax_category_id',
    input: 'gnmDepreciationExpensesTaxCategoryId',
    label: 'general and management depreciation expenses',
  },
  {
    column: 'marketing_depreciation_expenses_tax_category_id',
    input: 'marketingDepreciationExpensesTaxCategoryId',
    label: 'marketing depreciation expenses',
  },
  // form 973 part D and the corporate tax ruling compliance report
  {
    column: 'development_foreign_tax_category_id',
    input: 'developmentForeignTaxCategoryId',
    label: 'foreign development',
  },
  {
    column: 'development_local_tax_category_id',
    input: 'developmentLocalTaxCategoryId',
    label: 'local development',
  },
  // form 973 part B: how the gross salary of the year is booked (`salaryBookingOf`). It also
  // reads the exchange rate and the two fee categories, which nearly every charge posts to, so
  // guarding those would refuse most changes under a lock: they are logged only
  {
    column: 'salary_expenses_tax_category_id',
    input: 'salaryExpensesTaxCategoryId',
    label: 'salary expenses',
  },
  {
    column: 'zkufot_expenses_tax_category_id',
    input: 'zkufotExpensesTaxCategoryId',
    label: 'imputed salary benefits expenses',
  },
  {
    column: 'social_security_expenses_tax_category_id',
    input: 'socialSecurityExpensesTaxCategoryId',
    label: 'social security expenses',
  },
  {
    column: 'training_fund_expenses_tax_category_id',
    input: 'trainingFundExpensesTaxCategoryId',
    label: 'training fund expenses',
  },
  {
    column: 'pension_fund_expenses_tax_category_id',
    input: 'pensionFundExpensesTaxCategoryId',
    label: 'pension fund expenses',
  },
  {
    column: 'compensation_fund_expenses_tax_category_id',
    input: 'compensationFundExpensesTaxCategoryId',
    label: 'compensation fund expenses',
  },
  {
    column: 'recovery_reserve_expenses_tax_category_id',
    input: 'recoveryReserveExpensesTaxCategoryId',
    label: 'recovery reserve expenses',
  },
] as const satisfies readonly { column: Column; input: keyof AdminContextInput; label: string }[];

/**
 * The securities keys the tax computation reads (`calculateTaxAmounts`), and the local dividend
 * and withholding ones the semi-annual securities report reads with them
 */
const REPORT_READ_SECURITIES_KEYS: readonly SecuritiesTaxCategoryKey[] = [
  'FOREIGN_SECURITIES_FAIR_VALUE_GAIN',
  'FOREIGN_SECURITIES_FAIR_VALUE_LOSS',
  'FOREIGN_SECURITIES_EXCHANGE_REVALUATION',
  'FOREIGN_SECURITIES_SALE_GAIN',
  'FOREIGN_SECURITIES_SALE_LOSS',
  'FOREIGN_SECURITIES_SALE_EXCHANGE_GAIN',
  'FOREIGN_SECURITIES_SALE_EXCHANGE_LOSS',
  'FOREIGN_SECURITIES_FEES',
  'FINANCIAL_CONSULTANCY',
  'FOREIGN_DIVIDEND_INCOME',
  'FOREIGN_BOND_INTEREST_INCOME',
  'LOCAL_BOND_INTEREST_INCOME',
  'FOREIGN_DIVIDEND_WITHHOLDING_TAX',
  'FOREIGN_BOND_WITHHOLDING_TAX',
  'LOCAL_DIVIDEND_INCOME',
  'LOCAL_DIVIDEND_WITHHOLDING_TAX',
  'LOCAL_BOND_WITHHOLDING_TAX',
];

/** What a request asks to change: the input of `updateAdminContext`, or a securities patch */
export type AdminContextChange = {
  mutation: 'updateAdminContext' | 'updateSecuritiesContext';
  context?: AdminContextInput;
  securities?: SecuritiesContextPatch;
};

type GuardedChange = {
  /** The setting as the refusal names it */
  label: string;
  /** The setting as the API names it: an input field, or a securities key */
  setting: string;
  from: string | null;
  to: string | null;
};

/** The guarded settings the request would change, against the stored row */
export function guardedSettingChanges(
  row: IGetAdminContextsResult,
  change: AdminContextChange,
): GuardedChange[] {
  const changes: GuardedChange[] = [];
  for (const { column, input, label } of REPORT_READ_SETTINGS) {
    const from = idOf(row[column]);
    // an omitted or null field keeps the stored value
    const to = idOf(change.context?.[input]) ?? from;
    if (to !== from) {
      changes.push({ label, setting: input, from, to });
    }
  }
  if (change.securities) {
    const current = parseStoredSecuritiesContext(row.securities_context);
    const next = mergeSecuritiesContext(current, change.securities);
    for (const key of REPORT_READ_SECURITIES_KEYS) {
      const from = idOf(current.taxCategories[key]);
      const to = idOf(next.taxCategories[key]);
      if (to !== from) {
        changes.push({ label: securitiesTaxCategoryLabel(key), setting: key, from, to });
      }
    }
  }
  return changes;
}

const comparable = (value: unknown): unknown =>
  value instanceof Date
    ? value.toISOString()
    : value !== null && typeof value === 'object'
      ? JSON.stringify(value)
      : (value ?? null);

function securitiesSettings(context: SecuritiesContext): Record<string, unknown> {
  return {
    'securities.foreignSecuritiesBusinessId': context.foreignSecuritiesBusinessId,
    'securities.sortCode': context.sortCode,
    ...Object.fromEntries(
      SECURITIES_TAX_CATEGORY_KEYS.map(key => [
        `securities.${key}`,
        context.taxCategories[key] ?? null,
      ]),
    ),
  };
}

/**
 * What differs between two stored rows, by column, with the securities context by key: the
 * `changes` of the audit entry. Empty when the request changed nothing.
 */
export function storedSettingChanges(
  before: IGetAdminContextsResult,
  after: IGetAdminContextsResult,
): Record<string, { from: unknown; to: unknown }> {
  const flat = (row: IGetAdminContextsResult): Record<string, unknown> => {
    const { securities_context, ...columns } = row;
    return {
      ...columns,
      ...securitiesSettings(parseStoredSecuritiesContext(securities_context)),
    };
  };
  const from = flat(before);
  const to = flat(after);
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const key of Object.keys(to)) {
    if (comparable(from[key]) !== comparable(to[key])) {
      changes[key] = { from: from[key] ?? null, to: to[key] ?? null };
    }
  }
  return changes;
}

/** The refusal of one setting: which, the tax category in the way, and the lock date */
function lockedSettingMessage(label: string, name: string, ledgerLock: string): string {
  return `The ${label} tax category setting cannot be changed: tax category "${name}" has ledger records in the locked period (the ledger is locked until ${ledgerLock}).`;
}

const lockedSettingsAdviceMessage =
  'The reports of the locked years are computed from this setting as it is now, so changing it would change years that were already reported. To keep them as they were reported, leave the setting as it is and change the classification of the tax category itself from a tax year on (classificationFromYear), or choose a tax category that has no ledger records in the locked years.';

/**
 * Runs a change of the business's settings (`write`) in one transaction with its check and its
 * audit entry.
 *
 * - The stored row is locked first, so the check, the write and the entry see one state, and the
 *   ledger lock cannot move meanwhile (`moveLedgerLock` takes the same row lock).
 * - A change of a setting the reports read by identity is refused (`LockedPeriodSettingError`)
 *   when the tax category it names, or the one it would name, has ledger records in the locked
 *   period: the reports of the locked years would be computed differently. Setting one for the
 *   first time is refused the same way. The retained earnings account is not replaced at all
 *   while a ledger lock is set, whatever posts to it.
 * - Every change that stores another value is logged (`ADMIN_CONTEXT_UPDATED`) with the values
 *   before and after and who made it; a request that changes nothing logs nothing.
 *
 * It applies to every caller alike: the web app, an API key and an AI agent.
 */
export async function changeAdminContextSettings<T>(
  context: { injector: Injector; request?: Request },
  change: AdminContextChange,
  write: () => Promise<T>,
): Promise<T> {
  const { injector } = context;
  const adminContextProvider = injector.get(AdminContextProvider);
  // read before the scope opens: independent of the row, and not to be held under its lock
  const [authContext, userId] = await Promise.all([
    injector.get(AuthContextProvider).getAuthContext(),
    getActingUserId(injector),
  ]);
  const agentClient = agentClientOf(context.request);

  return injector.get(TenantAwareDBClient).transaction(async client => {
    const before = await adminContextProvider.getStoredRowForUpdate(client);

    const retainedEarnings = idOf(before.retained_earnings_tax_category_id);
    const nextRetainedEarnings = idOf(change.context?.retainedEarningsTaxCategoryId);
    // Reports of every year open the earlier years' result on this account, so replacing it
    // would rewrite the reports of the locked years too. Setting it for the first time does not.
    if (
      before.ledger_lock &&
      retainedEarnings &&
      nextRetainedEarnings &&
      nextRetainedEarnings !== retainedEarnings
    ) {
      throw new GraphQLError(
        'The retained earnings account cannot be replaced while a ledger lock is set, because the reports of the locked years open on it',
      );
    }

    const guarded = guardedSettingChanges(before, change);
    if (guarded.length > 0) {
      const lockedUse = await injector
        .get(LockedPeriodUseProvider)
        .getLockedPeriodUse(client, [
          ...new Set(guarded.flatMap(({ from, to }) => [from, to]).filter(id => id != null)),
        ]);
      const refused = guarded.flatMap(change => {
        const usedId = [change.from, change.to].find(
          id => id && lockedUse?.reopenToByEntity.has(id),
        );
        return usedId ? [{ ...change, usedId }] : [];
      });
      if (lockedUse && refused.length > 0) {
        const names = await Promise.all(
          refused.map(({ usedId }) =>
            injector
              .get(FinancialEntitiesProvider)
              .getFinancialEntityByIdLoader.load(usedId)
              .then(entity => entity?.name ?? usedId)
              .catch(() => usedId),
          ),
        );
        // one line per setting, then what to do instead: the client translates each line
        throw new LockedPeriodSettingError(
          [
            ...refused.map(({ label }, index) =>
              lockedSettingMessage(label, names[index]!, lockedUse.ledgerLock),
            ),
            lockedSettingsAdviceMessage,
          ].join('\n'),
          {
            settings: refused.map(({ setting }) => setting),
            financialEntityIds: [...new Set(refused.map(({ usedId }) => usedId))],
            ledgerLock: lockedUse.ledgerLock,
          },
        );
      }
    }

    const result = await write();

    const after = await adminContextProvider.getStoredRowForUpdate(client);
    const changes = storedSettingChanges(before, after);
    if (Object.keys(changes).length > 0) {
      await injector.get(AuditLogsProvider).log(
        {
          ownerId: before.id,
          userId: userId ?? undefined,
          auth0UserId: authContext?.user?.auth0UserId ?? undefined,
          action: 'ADMIN_CONTEXT_UPDATED',
          entity: 'AdminContext',
          entityId: before.id,
          details: {
            mutation: change.mutation,
            changes,
            // who acted when no user row stands behind the request (an API key), and through what
            actor: authContext?.user?.userId ?? null,
            authType: authContext?.authType ?? null,
            ...(agentClient ? { agentClient } : {}),
          },
        },
        client,
      );
    }
    return result;
  });
}
