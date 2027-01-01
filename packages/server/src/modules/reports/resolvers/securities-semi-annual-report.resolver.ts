import { GraphQLError } from 'graphql';
import type { Currency } from '../../../shared/enums.js';
import { formatFinancialAmount, formatFinancialIntAmount } from '../../../shared/helpers/amount.js';
import { currentTenantYear, todayTimelessDate } from '../../../shared/helpers/tenant-timezone.js';
import { compareTimelessDates } from '../../../shared/helpers/timeless-date.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { ScopeProvider } from '../../auth/providers/scope.provider.js';
import { CorporateTaxesProvider } from '../../corporate-taxes/providers/corporate-taxes.provider.js';
import { AdminBusinessesProvider } from '../../financial-entities/providers/admin-businesses.provider.js';
import { isForeignTaxAlone } from '../helpers/foreign-tax-withheld.helper.js';
import {
  collectHalfDisposals,
  collectHalfSecuritiesExpenses,
  collectHalfSecuritiesIncome,
  type SemiAnnualIncomeItem,
  type SemiAnnualIssue,
} from '../helpers/securities-semi-annual-report-data.helper.js';
import {
  computeSemiAnnualDeclaration,
  getSemiAnnualPeriod,
  isTaxableIncome,
  type CapitalLossOffsetSelection,
  type IncomeItemOffset,
} from '../helpers/securities-semi-annual-report.helper.js';
import type { ReportsModule } from '../types.js';

const MIN_YEAR = 2000;

function toCapitalLossOffsetSelection(
  input: ReportsModule.SecuritiesCapitalLossOffsetInput | null | undefined,
): CapitalLossOffsetSelection {
  if (!input) {
    return { rule: 'NOT_COVERED_BY_FOREIGN_TAX_CREDIT' };
  }
  if (input.rule === 'SELECTED_ITEMS') {
    return { rule: 'SELECTED_ITEMS', itemIds: input.itemIds ?? [] };
  }
  if (input.itemIds != null) {
    throw new GraphQLError(`itemIds can only be given with the SELECTED_ITEMS rule`, {
      extensions: { code: 'BAD_USER_INPUT' },
    });
  }
  return { rule: input.rule };
}

/** The selected item ids that name none of the records, by ledger record, charge or execution */
function unmatchedItemIds(
  itemIds: readonly string[],
  records: readonly Pick<SemiAnnualIncomeItem, 'id' | 'chargeId' | 'executionId'>[],
): string[] {
  const known = new Set(
    records.flatMap(record => [record.id, record.chargeId, record.executionId]).filter(id => !!id),
  );
  return [...new Set(itemIds)].filter(id => !known.has(id));
}

export const securitiesSemiAnnualReportResolvers: ReportsModule.Resolvers = {
  Query: {
    securitiesSemiAnnualReport: async (
      _,
      { year, half, priorYearsLosses, businessId: requestedBusinessId, capitalLossOffset },
      { injector },
    ) => {
      if (!Number.isInteger(year) || year < MIN_YEAR || year > currentTenantYear()) {
        throw new GraphQLError(`Invalid year: ${year}`, { extensions: { code: 'BAD_USER_INPUT' } });
      }
      if (
        priorYearsLosses != null &&
        (!Number.isFinite(priorYearsLosses) || priorYearsLosses < 0)
      ) {
        throw new GraphQLError('Prior years losses must be a non-negative amount', {
          extensions: { code: 'BAD_USER_INPUT' },
        });
      }

      const lossOffsetSelection = toCapitalLossOffsetSelection(capitalLossOffset);

      // A requested business must be within the read scope; default to the request's own
      let ownerId: string;
      if (requestedBusinessId) {
        await injector.get(ScopeProvider).getReadScope([requestedBusinessId]);
        ownerId = requestedBusinessId;
      } else {
        ({ ownerId } = await injector.get(AdminContextProvider).getVerifiedAdminContext());
      }

      const period = getSemiAnnualPeriod(year, half);
      const [ownerAdminContext, owner, corporateTaxes] = await Promise.all([
        injector.get(AdminContextProvider).adminContextByOwnerIdLoader.load(ownerId),
        injector.get(AdminBusinessesProvider).getAdminBusinessByIdLoader.load(ownerId),
        injector.get(CorporateTaxesProvider).getCorporateTaxesByCorporateIdLoader.load(ownerId),
      ]);
      if (!ownerAdminContext) {
        throw new GraphQLError(`No admin context is set for business ${ownerId}`);
      }
      if (!owner) {
        throw new GraphQLError(`Business ${ownerId} is not an admin business`);
      }
      const localCurrency = ownerAdminContext.defaultLocalCurrency;

      const firstHalf = half === 'H2' ? getSemiAnnualPeriod(year, 'H1') : null;
      const adminContext = ownerAdminContext;
      const [disposals, securitiesIncome, securitiesExpenses, firstHalfDisposals, firstHalfIncome] =
        await Promise.all([
          collectHalfDisposals(injector, { ownerId, period, localCurrency }),
          // a withholding line edited down to the foreign tax is all foreign tax, as the annual
          // computation reads it, so the default offset leaves out the same covered income
          collectHalfSecuritiesIncome(injector, {
            ownerId,
            period,
            adminContext,
            isForeignTaxAlone,
          }),
          collectHalfSecuritiesExpenses(injector, { ownerId, period, adminContext }),
          firstHalf
            ? collectHalfDisposals(injector, { ownerId, period: firstHalf, localCurrency })
            : null,
          firstHalf
            ? collectHalfSecuritiesIncome(injector, {
                ownerId,
                period: firstHalf,
                adminContext,
                isForeignTaxAlone,
              })
            : null,
        ]);
      // whole shekels per category, so the categories add up to the line
      const expenses = securitiesExpenses.expenses.map(expense => ({
        ...expense,
        amount: Math.round(expense.amount),
      }));

      // the regular rate, as on "special" income: a reduced preferred-enterprise rate does not
      // reach capital gains or passive income
      const corporateTax = [...corporateTaxes]
        .sort((a, b) => compareTimelessDates(b.date, a.date))
        .find(row => compareTimelessDates(row.date, period.fromDate) <= 0);
      const taxRate = corporateTax ? Number(corporateTax.original_tax_rate) / 100 : null;

      const figures = {
        taxRate: taxRate != null && Number.isFinite(taxRate) ? taxRate : null,
        priorYearsLosses: priorYearsLosses ?? 0,
        sales: disposals.sales,
        income: securitiesIncome.income,
        expenses: expenses.reduce((total, expense) => total + expense.amount, 0),
        capitalLossOffset: lossOffsetSelection,
      };
      const declaration = computeSemiAnnualDeclaration(
        firstHalfDisposals && firstHalfIncome
          ? {
              ...figures,
              half: 'H2',
              firstHalf: { sales: firstHalfDisposals.sales, income: firstHalfIncome.income },
            }
          : { ...figures, half: 'H1' },
      );

      const issues: SemiAnnualIssue[] = [];
      let unmatched: string[] = [];
      if (lossOffsetSelection.rule === 'SELECTED_ITEMS') {
        // the selection is the year's: an id may name a record of the other half
        unmatched = unmatchedItemIds(lossOffsetSelection.itemIds, [
          ...securitiesIncome.income,
          ...(firstHalfIncome?.income ?? []),
        ]);
        if (unmatched.length > 0 && half === 'H1') {
          const secondHalfIncome = await collectHalfSecuritiesIncome(injector, {
            ownerId,
            period: getSemiAnnualPeriod(year, 'H2'),
            adminContext,
            isForeignTaxAlone,
          });
          unmatched = unmatchedItemIds(unmatched, secondHalfIncome.income);
        }
        if (unmatched.length > 0) {
          issues.push({
            message: `The capital loss offset selection names items that match no dividend or interest record of the year, so the loss offsets nothing for them; select them again in Appendix B: ${unmatched.join(', ')}`,
          });
        }
      }
      const today = todayTimelessDate();
      if (compareTimelessDates(today, period.fromDate) < 0) {
        issues.push({ message: `The half has not started yet: there is nothing to report` });
      } else if (compareTimelessDates(today, period.toDate) <= 0) {
        issues.push({ message: `The half has not ended yet: the figures cover it until today` });
      }
      if (declaration.capitalGainsTax == null) {
        issues.push({
          message: `No corporate tax rate is set for ${period.fromDate}, so no tax or advance is worked out`,
        });
      }
      if (
        declaration.firstHalfNetRealCapitalGain != null &&
        declaration.firstHalfNetRealCapitalGain < 0 &&
        firstHalfIncome?.income.some(item => isTaxableIncome(item.kind, item.locality))
      ) {
        // the selection re-settles the first half, which may have been filed with another one
        issues.push({
          message: `The first half's capital loss is carried into this one after offsetting ${formatFinancialIntAmount(declaration.firstHalfCapitalLossOffsetAgainstOwnIncome ?? 0, localCurrency).formatted} of the first half's own dividends and interest, under the capital loss offset selection now set (see the first half's records in Appendix B). Check that this matches the first half's report as filed, or select the same income`,
        });
      }
      issues.push(
        ...securitiesExpenses.issues,
        ...disposals.issues,
        ...securitiesIncome.issues,
        ...[...(firstHalfDisposals?.issues ?? []), ...(firstHalfIncome?.issues ?? [])].map(
          issue => ({
            ...issue,
            message: `First half (losses carried to this one): ${issue.message}`,
          }),
        ),
      );

      const id = [
        `securities-semi-annual:${ownerId}:${year}:${half}:${priorYearsLosses ?? 0}`,
        lossOffsetSelection.rule,
        ...(lossOffsetSelection.rule === 'SELECTED_ITEMS'
          ? [[...new Set(lossOffsetSelection.itemIds)].sort().join(',')]
          : []),
      ].join(':');
      const int = (amount: number) => formatFinancialIntAmount(amount, localCurrency);
      const intOrNull = (amount: number | null) => (amount == null ? null : int(amount));
      const amount = (value: number, currency: Currency = localCurrency) =>
        formatFinancialAmount(value, currency);
      const incomeItems = (
        items: readonly SemiAnnualIncomeItem[],
        offsets: readonly IncomeItemOffset[],
        itemsHalf: typeof half,
      ) =>
        items.map((item, index) => ({
          id: `${id}:income:${itemsHalf}:${item.id}`,
          ledgerRecordId: item.id,
          kind: item.kind,
          locality: item.locality,
          chargeId: item.chargeId,
          executionId: item.executionId,
          date: item.date,
          security: item.security,
          description: item.description,
          gross: amount(item.gross),
          foreignTaxWithheld: amount(item.foreignTaxWithheld),
          israeliTaxWithheld: amount(item.israeliTaxWithheld),
          capitalLossOffsetEligible: offsets[index]?.eligible ?? false,
          capitalLossOffset: amount(offsets[index]?.capitalLossOffset ?? 0),
        }));

      return {
        id,
        owner,
        year,
        half,
        fromDate: period.fromDate,
        toDate: period.toDate,
        dueDate: period.dueDate,
        taxRate: declaration.capitalGainsTax == null ? null : taxRate,
        salesTurnover: int(declaration.salesTurnover),
        totalRealGains: int(declaration.totalRealGains),
        totalLosses: int(declaration.totalLosses),
        periodNetRealCapitalGain: int(declaration.netRealCapitalGain),
        inflationaryAmount: int(declaration.inflationaryAmount),
        priorYearsLosses: int(declaration.priorYearsLosses),
        firstHalfNetRealCapitalGain: intOrNull(declaration.firstHalfNetRealCapitalGain),
        lossesCarriedForward: int(declaration.lossesCarriedForward),
        netRealCapitalGain: int(declaration.netRealCapitalGainAfterLosses),
        dividendIncome: int(declaration.dividendIncome),
        interestIncome: int(declaration.interestIncome),
        incomeSummary: declaration.incomeSummary.map(bucket => ({
          id: `${id}:income:${bucket.kind}:${bucket.locality}`,
          kind: bucket.kind,
          locality: bucket.locality,
          gross: int(bucket.gross),
          foreignTaxWithheld: int(bucket.foreignTaxWithheld),
          israeliTaxWithheld: int(bucket.israeliTaxWithheld),
          taxable: bucket.taxable,
          capitalLossOffset: int(bucket.capitalLossOffset),
          expensesDeducted: int(bucket.expensesDeducted),
          tax: intOrNull(bucket.tax),
          foreignTaxCredit: intOrNull(bucket.foreignTaxCredit),
        })),
        capitalLossOffsetAgainstIncome: int(declaration.capitalLossOffsetAgainstIncome),
        capitalLossOffsetRule: declaration.capitalLossOffsetRule,
        capitalLossOffsetUnmatchedItemIds: unmatched,
        firstHalfCapitalLossOffsetAgainstIncome: int(
          declaration.firstHalfCapitalLossOffsetAgainstIncome,
        ),
        securitiesExpenses: int(declaration.securitiesExpenses),
        expenseSummary: expenses.map(expense => ({
          id: `${id}:expense:${expense.key}`,
          key: expense.key,
          taxCategoryId: expense.taxCategoryId,
          name: expense.name,
          amount: int(expense.amount),
        })),
        expensesDeductedFromGains: int(declaration.expensesDeductedFromGains),
        expensesDeductedFromIncome: int(declaration.expensesDeductedFromIncome),
        unusedExpenses: int(declaration.unusedExpenses),
        taxableCapitalGain: int(declaration.taxableCapitalGain),
        capitalGainsTax: intOrNull(declaration.capitalGainsTax),
        dividendsTax: intOrNull(declaration.dividendsTax),
        interestTax: intOrNull(declaration.interestTax),
        grossTax: intOrNull(declaration.grossTax),
        foreignTaxCredit: intOrNull(declaration.foreignTaxCredit),
        taxLiability: intOrNull(declaration.taxLiability),
        israeliTaxWithheldOnSales: int(declaration.israeliTaxWithheld),
        israeliTaxWithheldOnIncome: int(declaration.israeliTaxWithheldOnIncome),
        israeliTaxWithheldOnExemptIncome: int(declaration.israeliTaxWithheldOnExemptIncome),
        taxAdvance: intOrNull(declaration.taxAdvance),
        excessCredits: intOrNull(declaration.excessCredits),
        advanceNotes: declaration.advanceNotes,
        sales: disposals.sales.map(sale => ({
          id: sale.id,
          securityBusinessId: sale.securityBusinessId,
          tradeDate: sale.tradeDate,
          tradeType: sale.tradeType,
          security: sale.security,
          quantity: sale.quantity,
          consideration: amount(sale.consideration),
          cost: sale.cost == null ? null : amount(sale.cost),
          nominalGain: sale.nominalGain == null ? null : amount(sale.nominalGain),
          inflationaryAmount: sale.realGain == null ? null : amount(sale.inflationaryAmount),
          realGain: sale.realGain == null ? null : amount(sale.realGain),
          israeliTaxWithheld: amount(sale.israeliTaxWithheld),
          error: sale.error,
        })),
        incomeItems: incomeItems(securitiesIncome.income, declaration.incomeItemOffsets, half),
        firstHalfCapitalLossOffsetAgainstOwnIncome: intOrNull(
          declaration.firstHalfCapitalLossOffsetAgainstOwnIncome,
        ),
        firstHalfIncomeItems:
          firstHalfIncome && declaration.firstHalfIncomeItemOffsets
            ? incomeItems(firstHalfIncome.income, declaration.firstHalfIncomeItemOffsets, 'H1')
            : null,
        issues: issues.map((issue, index) => ({
          id: `${id}:issue:${index}`,
          message: issue.message,
          executionId: issue.executionId ?? null,
          chargeId: issue.chargeId ?? null,
          missingTaxCategory: issue.missingTaxCategory ?? null,
        })),
      };
    },
  },
};
