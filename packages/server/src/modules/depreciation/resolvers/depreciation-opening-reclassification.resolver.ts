import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { formatFinancialAmount } from '../../../shared/helpers/index.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { TaxCategoriesProvider } from '../../financial-entities/providers/tax-categories.provider.js';
import { LedgerProvider } from '../../ledger/providers/ledger.provider.js';
import { calculateAssetYear } from '../helpers/asset-depreciation.helper.js';
import { loadAssetInput, loadDisposalInputs } from '../helpers/depreciation-disposals.helper.js';
import {
  buildOpeningReclassificationDraft,
  type AccountTransfer,
} from '../helpers/depreciation-opening-reclassification.helper.js';
import { DepreciationCategoriesProvider } from '../providers/depreciation-categories.provider.js';
import { DepreciationCategoryAccountsProvider } from '../providers/depreciation-category-accounts.provider.js';
import { DepreciationDisposalsProvider } from '../providers/depreciation-disposals.provider.js';
import { DepreciationProvider } from '../providers/depreciation.provider.js';
import type { DepreciationModule } from '../types.js';

/** Accumulated depreciation at 1 January of `year` per category, from the business's asset records */
async function loadOpeningsByCategory(injector: Injector, year: number) {
  const records = await injector
    .get(DepreciationProvider)
    .getDepreciationRecordsActivatedBy({ date: `${year - 1}-12-31` as TimelessDateString });
  return Promise.all(
    records.map(async record => {
      const category = await injector
        .get(DepreciationCategoriesProvider)
        .getDepreciationCategoriesByIdLoader.load(record.category);
      if (!category) {
        throw new GraphQLError(`Depreciation category with id ${record.category} not found`);
      }
      const [disposals, asset] = await Promise.all([
        injector
          .get(DepreciationDisposalsProvider)
          .getDisposalsByDepreciationIdLoader.load(record.id),
        loadAssetInput(injector, record, category),
      ]);
      const { openingAccumulatedDepreciation } = calculateAssetYear(
        asset,
        await loadDisposalInputs(injector, record, disposals),
        year,
      );
      return { categoryId: record.category, amount: openingAccumulatedDepreciation };
    }),
  );
}

export const depreciationOpeningReclassificationResolvers: DepreciationModule.Resolvers = {
  Query: {
    depreciationOpeningReclassificationDraft: async (_, { year }, { injector }) => {
      if (!Number.isInteger(year) || year < 2000 || year > 2100) {
        throw new GraphQLError('The tax year must be a year from 2000 to 2100.');
      }
      const {
        ownerId,
        defaultLocalCurrency,
        depreciation: { accumulatedDepreciationTaxCategoryId },
      } = await injector.get(AdminContextProvider).getVerifiedAdminContext();
      if (!accumulatedDepreciationTaxCategoryId) {
        throw new GraphQLError('Accumulated depreciation tax category is not defined');
      }
      const rows = await injector
        .get(DepreciationCategoryAccountsProvider)
        .getAccountsByOwnerIdLoader.load(ownerId);
      const accumulatedAccountIds = [
        ...new Set([
          accumulatedDepreciationTaxCategoryId,
          ...rows.flatMap(row => row.accumulated_depreciation_tax_category_id ?? []),
        ]),
      ];
      const yearStart = `${year}-01-01` as TimelessDateString;
      const ledgerProvider = injector.get(LedgerProvider);
      const [openings, balanceRows, ledgerRecords] = await Promise.all([
        loadOpeningsByCategory(injector, year),
        ledgerProvider.getLedgerBalancesBeforeDate({ beforeDate: yearStart, ownerId }),
        ledgerProvider.getLedgerRecordsByEntities({
          ownerIds: [ownerId],
          entityIds: accumulatedAccountIds,
          fromDate: yearStart,
        }),
      ]);

      // a transfer is a record with one accumulated account on each side; the generated yearly
      // credit and a disposal's debit have another kind of account on the other side
      const accumulated = new Set(accumulatedAccountIds);
      const transfers: AccountTransfer[] = [];
      for (const record of ledgerRecords) {
        for (const slot of [1, 2] as const) {
          const debit = record[`debit_entity${slot}`];
          const credit = record[`credit_entity${slot}`];
          const amount = Number(record[`debit_local_amount${slot}`] ?? 0);
          if (
            debit &&
            credit &&
            debit !== credit &&
            accumulated.has(debit) &&
            accumulated.has(credit) &&
            amount !== 0
          ) {
            transfers.push({
              id: record.id,
              chargeId: record.charge_id,
              date: record.invoice_date,
              debitAccountId: debit,
              creditAccountId: credit,
              amount,
              description: record.description,
            });
          }
        }
      }

      const balanceByAccount = new Map(
        balanceRows.map(row => [row.entity_id, Number(row.sum ?? 0)] as const),
      );
      const draft = buildOpeningReclassificationDraft({
        year,
        fallbackAccountId: accumulatedDepreciationTaxCategoryId,
        rows,
        openings,
        transfers,
        ledgerBalanceOf: accountId => balanceByAccount.get(accountId) ?? 0,
      });

      const taxCategory = async (id: string) => {
        const row = await injector.get(TaxCategoriesProvider).taxCategoryByIdLoader.load(id);
        if (!row) {
          throw new GraphQLError(`Tax category not found in this business: ${id}`);
        }
        return row;
      };
      const money = (amount: number) => formatFinancialAmount(amount, defaultLocalCurrency);

      return {
        id: `${ownerId}:${year}`,
        year: draft.year,
        date: draft.date,
        groups: await Promise.all(
          draft.groups
            .filter(group => group.openingAccumulatedDepreciation !== 0)
            .map(async group => {
              const category = await injector
                .get(DepreciationCategoriesProvider)
                .getDepreciationCategoriesByIdLoader.load(group.categoryId);
              if (!category) {
                throw new GraphQLError(
                  `Depreciation category with id ${group.categoryId} not found`,
                );
              }
              return {
                category,
                openingAccumulatedDepreciation: money(group.openingAccumulatedDepreciation),
                accountBefore: await taxCategory(group.accountBeforeId),
                accountFrom: await taxCategory(group.accountFromId),
              };
            }),
        ),
        lines: await Promise.all(
          draft.lines.map(async line => ({
            debitAccount: await taxCategory(line.debitAccountId),
            creditAccount: await taxCategory(line.creditAccountId),
            amount: money(line.amount),
            openingAccumulatedDepreciation: money(line.openingAccumulatedDepreciation),
            alreadyTransferred: money(line.alreadyTransferred),
          })),
        ),
        balances: await Promise.all(
          draft.balances.map(async balance => ({
            account: await taxCategory(balance.accountId),
            ledgerBalance: money(balance.ledgerBalance),
            assetBasedBalance: money(balance.assetBasedBalance),
            difference: money(balance.difference),
          })),
        ),
        postedTransfers: await Promise.all(
          draft.postedTransfers.map(async transfer => ({
            id: transfer.id,
            chargeId: transfer.chargeId,
            date: transfer.date,
            debitAccount: await taxCategory(transfer.debitAccountId),
            creditAccount: await taxCategory(transfer.creditAccountId),
            amount: money(transfer.amount),
            description: transfer.description,
          })),
        ),
      };
    },
  },
};
