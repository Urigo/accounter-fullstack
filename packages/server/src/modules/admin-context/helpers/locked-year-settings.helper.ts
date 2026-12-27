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
 * Every other setting is read when a ledger is generated, and a locked record is not generated
 * again, so those change freely. The categories the year-end charges are recognised by (tax
 * expenses, depreciation, the reserves, the revaluations) are not in this list either: a change of
 * one is logged, not refused.
 */

type Column = keyof IGetAdminContextsResult;

/** Read by the tax computation (tax report, tax expenses charge, forms 6111, 1214 and 973) */
const REPORT_READ_SETTINGS = [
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
] as const satisfies readonly { column: Column; input: keyof AdminContextInput; label: string }[];

/** The securities keys the tax computation reads (`calculateTaxAmounts`) */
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
    const from = row[column] ?? null;
    // an omitted or null field keeps the stored value
    const to = change.context?.[input] ?? from;
    if (to !== from) {
      changes.push({ label, setting: input, from, to });
    }
  }
  if (change.securities) {
    const current = parseStoredSecuritiesContext(row.securities_context);
    const next = mergeSecuritiesContext(current, change.securities);
    for (const key of REPORT_READ_SECURITIES_KEYS) {
      const from = current.taxCategories[key] ?? null;
      const to = next.taxCategories[key] ?? null;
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

    const retainedEarnings = before.retained_earnings_tax_category_id;
    const nextRetainedEarnings = change.context?.retainedEarningsTaxCategoryId;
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
      for (const { label, setting, from, to } of guarded) {
        const usedId = [from, to].find(id => id && lockedUse?.reopenToByEntity.has(id));
        if (!lockedUse || !usedId) {
          continue;
        }
        const name = await injector
          .get(FinancialEntitiesProvider)
          .getFinancialEntityByIdLoader.load(usedId)
          .then(entity => entity?.name ?? usedId)
          .catch(() => usedId);
        throw new LockedPeriodSettingError(
          `The ${label} tax category setting cannot be changed: tax category "${name}" has ledger records in the locked period (the ledger is locked until ${lockedUse.ledgerLock}), and the reports of the locked years are computed from this setting. To keep the locked years as they were reported, leave the setting as it is and change the classification of the tax category itself from a tax year on (classificationFromYear), or choose a tax category that has no ledger records in the locked years.`,
          { setting, financialEntityIds: [usedId], ledgerLock: lockedUse.ledgerLock },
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
