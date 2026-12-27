import { GraphQLError, type GraphQLResolveInfo } from 'graphql';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { ScopeProvider } from '../../auth/providers/scope.provider.js';
import { ClassificationHistoryProvider } from '../../financial-entities/providers/classification-history.provider.js';
import { FinancialEntitiesProvider } from '../../financial-entities/providers/financial-entities.provider.js';
import { businessTransactionsSumFromLedgerRecords } from '../../financial-entities/resolvers/business-transactions-sum-from-ledger-records.resolver.js';
import { loadCompanyIdentity } from '../../reports/helpers/company-identity.helper.js';
import {
  FinancialStatementsProvider,
  storedFinalModel,
} from '../providers/financial-statements.provider.js';
import { STATEMENT_KEYS, type StatementsSettings } from './settings.helper.js';
import type { AccountSums, StatementsInput } from './statements-computation.helper.js';
import { loadStatementTemplateNames, loadStatementTemplates } from './templates.helper.js';

/**
 * Reads what the statements of a year are built from: the templates, the company, the accounts,
 * the ledger's sums and the finalized statements of the year before, when it was finalized.
 *
 * The sums are the dynamic report's own (`businessTransactionsSumFromLedgerRecords`, with the
 * filters that screen and its Excel export send: the dates and the owner, nothing else), over
 * three periods that follow each other, so every ledger record is read once:
 *
 * - from 1900-01-01, where the screen's balance sheet starts, to the end of the year before the
 *   prior year;
 * - the prior year;
 * - the year, which is the period the screen's profit and loss covers.
 *
 * That resolver filters by invoice date, both ends included, and adds up whole records, so the
 * balance the screen shows for 1900-01-01 to a 31 December is the sum of the periods up to it.
 */

/** The first day the dynamic report's balance sheet counts from. */
const BEGINNING_OF_BOOKS = '1900-01-01' as TimelessDateString;

const yearStart = (year: number) => `${year}-01-01` as TimelessDateString;
const yearEnd = (year: number) => `${year}-12-31` as TimelessDateString;

export async function loadStatementsInput(
  context: GraphQLModules.Context,
  info: GraphQLResolveInfo,
  params: { ownerId: string; year: number; settings: StatementsSettings },
): Promise<StatementsInput> {
  const { injector } = context;
  const { ownerId, year, settings } = params;

  const periodSums = async (
    fromDate: TimelessDateString,
    toDate: TimelessDateString,
    sumsCurrency: Awaited<
      ReturnType<AdminContextProvider['getVerifiedAdminContext']>
    >['defaultLocalCurrency'],
  ): Promise<AccountSums> => {
    const result = await businessTransactionsSumFromLedgerRecords(
      {},
      { filters: { fromDate, toDate, ownerIds: [ownerId] } },
      context,
      info,
    );
    if (!('businessTransactionsSum' in result)) {
      throw new GraphQLError(
        `Error fetching the ledger sums of ${fromDate} to ${toDate} for the financial statements`,
      );
    }
    const sums: Record<string, number> = {};
    for (const sum of await Promise.all(result.businessTransactionsSum)) {
      // the sums keep the ledger's local amounts under the request's own currency
      sums[sum.businessId] = sum[sumsCurrency].total;
    }
    return sums;
  };

  const [
    { defaultLocalCurrency: sumsCurrency },
    names,
    identity,
    entities,
    timeline,
    currency,
    priorRow,
  ] = await Promise.all([
    injector.get(AdminContextProvider).getVerifiedAdminContext(),
    loadStatementTemplateNames(injector, ownerId, year, settings.templates),
    loadCompanyIdentity(injector, ownerId, year),
    injector.get(FinancialEntitiesProvider).getAllFinancialEntities(),
    injector.get(ClassificationHistoryProvider).getTimeline(),
    injector.get(ScopeProvider).getBusinessPreference(ownerId, 'defaultLocalCurrency'),
    injector.get(FinancialStatementsProvider).getByYear(ownerId, year - 1),
  ]);

  const [nodes, beforePriorYear, priorYear, yearSums] = await Promise.all([
    loadStatementTemplates(injector, ownerId, names),
    periodSums(BEGINNING_OF_BOOKS, yearEnd(year - 2), sumsCurrency),
    periodSums(yearStart(year - 1), yearEnd(year - 1), sumsCurrency),
    periodSums(yearStart(year), yearEnd(year), sumsCurrency),
  ]);

  const templates = {} as StatementsInput['templates'];
  for (const statement of STATEMENT_KEYS) {
    const name = names[statement];
    const statementNodes = nodes[statement];
    // A template that was chosen and has since been deleted counts as none.
    templates[statement] = name && statementNodes ? { name, nodes: statementNodes } : null;
  }

  return {
    ownerId,
    year,
    settings,
    templates,
    sums: { beforePriorYear, priorYear, year: yearSums },
    // The sort code an account had in the year decides whether it is a profit and loss one.
    accounts: new Map(
      timeline
        .entitiesAt(entities, year)
        .map(entity => [entity.id, { name: entity.name, sortCode: entity.sort_code }]),
    ),
    company: {
      name: identity.companyName ?? '',
      registrationNumber: identity.fileNumber ?? null,
    },
    currency,
    priorFinal: priorRow ? storedFinalModel(priorRow) : null,
  };
}
