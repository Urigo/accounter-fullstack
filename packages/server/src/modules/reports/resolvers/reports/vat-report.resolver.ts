import { GraphQLError } from 'graphql';
import type {
  QueryVatReportArgs,
  ResolverFn,
  ResolversParentTypes,
  ResolversTypes,
  VatReportRecordResolvers,
  VatReportResultResolvers,
} from '../../../../__generated__/types.js';
import { formatFinancialAmount } from '../../../../shared/helpers/index.js';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { ChargesProvider } from '../../../charges/providers/charges.provider.js';
import {
  getPcn874Totals,
  getVatReportSummaryRecords,
  transactionsFromVatReportRecords,
} from '../../helpers/pcn.helper.js';
import { getVatRecords } from '../get-vat-records.resolver.js';

export const vatReport: ResolverFn<
  ResolversTypes['VatReportResult'],
  ResolversParentTypes['Query'],
  GraphQLModules.Context,
  Partial<QueryVatReportArgs>
> = async (_, args, { injector }) => ({
  ...(await getVatRecords(args, injector)),
  // Kept on the parent so `summary` can tell whether the records cover the whole month.
  filters: args.filters,
});

export const vatReportResultMapper: VatReportResultResolvers = {
  // Same records and same totals as the header of the PCN874 file for the month.
  summary: async (report, _, { injector }) => {
    const [records, { defaultLocalCurrency }] = await Promise.all([
      getVatReportSummaryRecords(report, injector),
      injector.get(AdminContextProvider).getVerifiedAdminContext(),
    ]);
    const totals = getPcn874Totals(transactionsFromVatReportRecords(records));
    return {
      taxableSalesAmount: formatFinancialAmount(totals.taxableSalesAmount, defaultLocalCurrency),
      taxableSalesVat: formatFinancialAmount(totals.taxableSalesVat, defaultLocalCurrency),
      salesRecordCount: totals.salesRecordCount,
      zeroValOrExemptSalesAmount: formatFinancialAmount(
        totals.zeroValOrExemptSalesCount,
        defaultLocalCurrency,
      ),
      otherInputsVat: formatFinancialAmount(totals.otherInputsVat, defaultLocalCurrency),
      equipmentInputsVat: formatFinancialAmount(totals.equipmentInputsVat, defaultLocalCurrency),
      inputsCount: totals.inputsCount,
      totalVat: formatFinancialAmount(totals.totalVat, defaultLocalCurrency),
    };
  },
};

/**
 * The row's identity and its charge. A document is one row of the report, on one side of it: the
 * id names both, so a client store keeps one record per row whichever month or filter asked for
 * it (a document both sides of which are businesses of the user is an expense of one and an income
 * of the other). `charge` hands the charge itself, so an edit to it shows on every row of it.
 */
export const vatReportRecordMapper: Pick<VatReportRecordResolvers, 'id' | 'charge'> = {
  id: raw => `${raw.documentId}:${raw.isExpense ? 'expense' : 'income'}`,
  charge: async (raw, _, { injector }) => {
    const charge = await injector.get(ChargesProvider).getChargeByIdLoader.load(raw.chargeId);
    if (!charge) {
      throw new GraphQLError(`Charge ID="${raw.chargeId}" not found`);
    }
    return charge;
  },
};
