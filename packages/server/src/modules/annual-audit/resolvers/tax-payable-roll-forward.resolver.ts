import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import {
  currentTenantYear,
  endOfTimelessYear,
  formatFinancialAmount,
  getTimelessDateYear,
  startOfTimelessYear,
} from '../../../shared/helpers/index.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { resolveTaxPayableAccounts } from '../../admin-context/helpers/tax-payable-accounts.helper.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import type { AdminContext } from '../../admin-context/types.js';
import { isActiveReportOwner, resolveReportOwner } from '../../auth/helpers/report-owner.helper.js';
import { ScopeProvider } from '../../auth/providers/scope.provider.js';
import { findYearEndFinancialCharges } from '../../charges/helpers/financial-charge-lookup.helper.js';
import { ChargeSpreadProvider } from '../../charges/providers/charge-spread.provider.js';
import { ChargesProvider } from '../../charges/providers/charges.provider.js';
import type { IGetChargesByIdsResult } from '../../charges/types.js';
import { ClassificationHistoryProvider } from '../../financial-entities/providers/classification-history.provider.js';
import { FinancialEntitiesProvider } from '../../financial-entities/providers/financial-entities.provider.js';
import { TaxCategoriesProvider } from '../../financial-entities/providers/tax-categories.provider.js';
import { LedgerProvider } from '../../ledger/providers/ledger.provider.js';
import {
  decorateLedgerRecords,
  PROFIT_LOSS_SORT_CODES,
  type DecoratedLedgerRecord,
} from '../../reports/helpers/profit-and-loss.helper.js';
import { calculateYearTax } from '../../reports/helpers/tax.helper.js';
import { getSortCodeTaxTreatments } from '../../sort-codes/helpers/tax-treatment.helper.js';
import { ChargeTagsProvider } from '../../tags/providers/charge-tags.provider.js';
import {
  buildTaxPayableRollForward,
  type RollForwardChargeInfo,
  type RollForwardEntityInfo,
  type TaxPayableMovement,
} from '../helpers/tax-payable-roll-forward.helper.js';
import { AnnualAuditProvider } from '../providers/annual-audit.provider.js';

/** Kept in sync with the `@requiresAnyRole` directives of the step 13 fields */
const ANNUAL_AUDIT_ROLES = ['business_owner', 'accountant'] as const;

/** Resolves the owner of a step 13 read or write, which must be the request's active business */
export async function resolveTaxPayableOwner(
  injector: Injector,
  requestedOwnerId: string,
  access: 'read' | 'write',
): Promise<string> {
  const ownerId = await resolveReportOwner(injector, requestedOwnerId, access, {
    allowedRoles: ANNUAL_AUDIT_ROLES,
    subject: 'annual audit',
  });
  if (!(await isActiveReportOwner(injector, ownerId))) {
    throw new GraphQLError(
      `Switch the active business to ${ownerId} to read its tax payable roll-forward: the tax computation reads the active business's settings`,
      { extensions: { code: 'FORBIDDEN' } },
    );
  }
  return ownerId;
}

/** The current tax of `year` as the tax report computes it */
/**
 * The current tax of `year` as the tax-expense charge computes it: the business's own records,
 * each with the classification its entities had in its tax year
 */
async function computeYearTax(
  injector: Injector,
  ownerId: string,
  adminContext: AdminContext,
  year: number,
): Promise<number> {
  const fromYear = year - 2;
  const [ledgerRecords, financialEntities, classificationTimeline] = await Promise.all([
    injector.get(LedgerProvider).getLedgerRecordsByDates({
      fromDate: startOfTimelessYear(fromYear),
      toDate: endOfTimelessYear(year),
      ownerId,
    }),
    injector.get(FinancialEntitiesProvider).getAllFinancialEntities(),
    injector.get(ClassificationHistoryProvider).getTimeline(),
  ]);
  const financialEntitiesDict = new Map(financialEntities.map(entity => [entity.id, entity]));
  const decoratedLedgerByYear = new Map<number, DecoratedLedgerRecord[]>();
  for (let ledgerYear = fromYear; ledgerYear <= year; ledgerYear++) {
    decoratedLedgerByYear.set(ledgerYear, []);
  }
  for (const record of ledgerRecords) {
    const recordYear = getTimelessDateYear(record.invoice_date);
    const [decoratedRecord] = decorateLedgerRecords(
      [record],
      classificationTimeline.entitiesByIdAt(financialEntitiesDict, recordYear),
    );
    decoratedLedgerByYear.get(recordYear)?.push(decoratedRecord);
  }
  const { currentTaxExpense } = await calculateYearTax(
    injector,
    year,
    decoratedLedgerByYear,
    undefined,
    adminContext,
  );
  return currentTaxExpense;
}

/** The accounts withheld tax sits on: bank deposit interest, local and foreign dividends and bonds */
function withholdingAccountIds(adminContext: AdminContext): string[] {
  const securities = adminContext.foreignSecurities.taxCategories;
  return [
    adminContext.bankDeposits.bankDepositWithholdingTaxCategoryId,
    securities.LOCAL_DIVIDEND_WITHHOLDING_TAX,
    securities.FOREIGN_DIVIDEND_WITHHOLDING_TAX,
    securities.LOCAL_BOND_WITHHOLDING_TAX,
    securities.FOREIGN_BOND_WITHHOLDING_TAX,
  ].filter((id): id is string => !!id);
}

export async function loadTaxPayableRollForward(injector: Injector, ownerId: string, year: number) {
  if (!Number.isInteger(year) || year < 2000 || year > currentTenantYear()) {
    throw new GraphQLError('Invalid year');
  }
  const adminContext = await injector.get(AdminContextProvider).getVerifiedAdminContext();
  const taxPayableAccounts = await resolveTaxPayableAccounts(injector, adminContext);
  const { accountIds } = taxPayableAccounts;
  const yearEnd = endOfTimelessYear(year);
  const nextYearStart = startOfTimelessYear(year + 1);
  // the advance for December is paid in January of the year after, sometimes a little later
  const nextYear = year + 1;
  const isLeapYear = nextYear % 4 === 0 && (nextYear % 100 !== 0 || nextYear % 400 === 0);
  const advancesWindowEnd = `${nextYear}-02-${isLeapYear ? 29 : 28}` as TimelessDateString;

  const [records, taxCategories, existingCharges, balances, notes, computed] = await Promise.all([
    injector.get(LedgerProvider).getLedgerRecordsByEntities({
      ownerIds: [ownerId],
      entityIds: accountIds,
      toDate: advancesWindowEnd,
    }),
    injector.get(TaxCategoriesProvider).getAllTaxCategories(),
    findYearEndFinancialCharges(injector, ownerId, adminContext, yearEnd, ['taxExpenses']),
    injector
      .get(LedgerProvider)
      .getLedgerBalancesBeforeDate({ beforeDate: nextYearStart, ownerId }),
    injector.get(AnnualAuditProvider).getTaxPayableNotes(ownerId, year),
    computeYearTax(injector, ownerId, adminContext, year).then(
      tax => ({ tax, error: null }),
      (error: unknown) => ({
        tax: null,
        error: error instanceof Error ? error.message : String(error),
      }),
    ),
  ]);

  const chargeIds = [
    ...new Set(
      records
        .filter(record => getTimelessDateYear(record.invoice_date) >= year)
        .map(record => record.charge_id),
    ),
  ];
  const [chargeRows, spreads, tags] = await Promise.all([
    injector.get(ChargesProvider).getChargeByIdLoader.loadMany(chargeIds),
    injector.get(ChargeSpreadProvider).getChargeSpreadByChargeIdLoader.loadMany(chargeIds),
    injector.get(ChargeTagsProvider).getTagsByChargeIDLoader.loadMany(chargeIds),
  ]);
  const charges = new Map<string, RollForwardChargeInfo>();
  const chargeRowsById = new Map<string, IGetChargesByIdsResult>();
  chargeIds.forEach((id, index) => {
    const row = chargeRows[index];
    const spread = spreads[index];
    const chargeTags = tags[index];
    if (row && !(row instanceof Error)) {
      chargeRowsById.set(id, row);
    }
    charges.set(id, {
      id,
      type: row && !(row instanceof Error) ? (row.type ?? null) : null,
      userDescription: row && !(row instanceof Error) ? row.user_description : null,
      yearsOfRelevance:
        spread && !(spread instanceof Error)
          ? spread.map(item => getTimelessDateYear(item.year_of_relevance as TimelessDateString))
          : [],
      tagNames:
        chargeTags && !(chargeTags instanceof Error) ? chargeTags.map(tag => tag.name ?? '') : [],
    });
  });

  // sort codes of every account the records name, and whether each tax category is tax-excluded
  const financialEntities = await injector.get(FinancialEntitiesProvider).getAllFinancialEntities();
  // as classified in the audited year (#6042): sort codes, tax exclusion and treatments
  const [classificationTimeline, sortCodeTaxTreatments] = await Promise.all([
    injector.get(ClassificationHistoryProvider).getTimeline(),
    getSortCodeTaxTreatments(injector, ownerId, year),
  ]);
  const taxExcluded = new Set(
    taxCategories.filter(tc => classificationTimeline.taxExcludedAt(tc, year)).map(tc => tc.id),
  );
  const entitiesAtYear = classificationTimeline.entitiesByIdAt(
    new Map(financialEntities.map(entity => [entity.id, entity])),
    year,
  );
  const entities = new Map<string, RollForwardEntityInfo>(
    [...entitiesAtYear.values()].map(entity => [
      entity.id,
      { sortCode: entity.sort_code ?? null, taxExcluded: taxExcluded.has(entity.id) },
    ]),
  );

  // the balance-sheet line, read on its own: the ledger balance of each of its accounts
  const balanceByEntity = new Map(
    balances
      .filter(balance => balance.entity_id)
      .map(balance => [balance.entity_id!, Number(balance.sum ?? 0)]),
  );
  const namesById = new Map(financialEntities.map(entity => [entity.id, entity.name]));
  const lineAccounts = (
    taxPayableAccounts.sortCode == null ? accountIds : taxPayableAccounts.lineAccountIds
  ).map(entityId => ({
    entityId,
    name: namesById.get(entityId) ?? entityId,
    balance: balanceByEntity.get(entityId) ?? 0,
  }));

  const result = buildTaxPayableRollForward({
    year,
    accountIds,
    accountsSource: taxPayableAccounts.source,
    sortCode: taxPayableAccounts.sortCode,
    lineAccounts,
    records,
    charges,
    entities,
    // the charge registered for the year's slot, or the one look-alike not registered yet
    taxExpensesChargeId:
      existingCharges.registered.taxExpenses?.id ??
      (existingCharges.unassigned.taxExpenses?.length === 1
        ? existingCharges.unassigned.taxExpenses[0].id
        : null),
    withholdingAccountIds: withholdingAccountIds(adminContext),
    internalWalletIds: adminContext.financialAccounts.internalWalletsIds,
    fineTaxCategoryId: adminContext.general.taxCategories.fineTaxCategoryId,
    profitLossSortCodes: PROFIT_LOSS_SORT_CODES,
    nontaxableLinkageSortCodes: [...sortCodeTaxTreatments.NONTAXABLE_LINKAGE],
    computedTax: computed.tax,
    notes,
  });

  return {
    result,
    computedTaxError: computed.error,
    chargeRowsById,
    currency:
      (await injector.get(ScopeProvider).getBusinessPreference(ownerId, 'defaultLocalCurrency')) ??
      undefined,
  };
}

/** The GraphQL shape of the roll-forward, with its accounts and charges loaded */
export async function taxPayableRollForwardResponse(
  injector: Injector,
  ownerId: string,
  year: number,
) {
  const { result, computedTaxError, chargeRowsById, currency } = await loadTaxPayableRollForward(
    injector,
    ownerId,
    year,
  );
  const amount = (value: number) => formatFinancialAmount(value, currency);
  const entityById = async (id: string) => {
    const entity = await injector
      .get(FinancialEntitiesProvider)
      .getFinancialEntityByIdLoader.load(id);
    if (!entity) {
      throw new GraphQLError(`Financial entity ID="${id}" not found`);
    }
    return entity;
  };
  const chargeById = async (id: string) => {
    const charge =
      chargeRowsById.get(id) ?? (await injector.get(ChargesProvider).getChargeByIdLoader.load(id));
    if (!charge) {
      throw new GraphQLError(`Charge ID="${id}" not found`);
    }
    return charge;
  };

  const movementResponse = async (movement: TaxPayableMovement) => ({
    id: `${ownerId}:${year}:tax-payable:${movement.key}`,
    charge: await chargeById(movement.chargeId),
    amount: amount(movement.amount),
    date: movement.date,
    description: movement.description,
    relatedYear: movement.relatedYear,
    reason: movement.reason,
    advancePeriod: movement.advancePeriod
      ? `${movement.advancePeriod.year}-${String(movement.advancePeriod.month).padStart(2, '0')}`
      : null,
    advancePeriodDeduced: movement.advancePeriod?.deduced ?? false,
    expenseAccounts: await Promise.all(
      movement.expenseAccounts.map(async account => ({
        id: `${ownerId}:${year}:tax-payable:${movement.key}:${account.entityId}`,
        account: await entityById(account.entityId),
        amount: amount(account.amount),
        addedBack: account.addedBack,
      })),
    ),
    note: movement.note,
  });

  return {
    id: `${ownerId}:${year}:tax-payable`,
    year,
    accounts: await Promise.all(result.accountIds.map(entityById)),
    accountsSource: result.accountsSource,
    sortCode: result.sortCode,
    missingAccounts: await Promise.all(result.missingAccountIds.map(entityById)),
    outsideLineAccounts: await Promise.all(result.outsideLineAccountIds.map(entityById)),
    openingBalance: amount(result.openingBalance),
    lines: await Promise.all(
      result.lines.map(async line => ({
        id: `${ownerId}:${year}:tax-payable:${line.kind}`,
        kind: line.kind,
        amount: amount(line.amount),
        movements: await Promise.all(line.movements.map(movementResponse)),
      })),
    ),
    advancesForYear: {
      id: `${ownerId}:${year}:tax-payable:advances-for-year`,
      amount: amount(result.advancesForYear.amount),
      movements: await Promise.all(result.advancesForYear.movements.map(movementResponse)),
    },
    closingBalance: amount(result.closingBalance),
    ledgerClosingBalance: amount(result.ledgerClosingBalance),
    closingBalanceMeaning: result.closingBalanceMeaning,
    computedTax: result.computedTax == null ? null : amount(result.computedTax),
    computedTaxError,
    taxForYearDifference:
      result.taxForYearDifference == null ? null : amount(result.taxForYearDifference),
    checks: result.checks.map(check => ({
      ...check,
      id: `${ownerId}:${year}:tax-payable:${check.kind}`,
    })),
    checksPassed: result.checksPassed,
  };
}
