import { GraphQLError, Kind, type GraphQLResolveInfo, type SelectionSetNode } from 'graphql';
import type {
  QueryVatReportArgs,
  ResolverFn,
  ResolversParentTypes,
  ResolversTypes,
  VatReportIncompleteDocumentResolvers,
  VatReportIncompleteReason,
  VatReportRecordResolvers,
  VatReportResultResolvers,
} from '../../../../__generated__/types.js';
import {
  endOfTimelessMonth,
  formatFinancialAmount,
  getMonthFromDescription,
  startOfTimelessMonth,
  timelessDateFromParts,
} from '../../../../shared/helpers/index.js';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { getChargeLedgerValidationStatus } from '../../../charges/helpers/ledger-validation-status.helper.js';
import { ChargesProvider } from '../../../charges/providers/charges.provider.js';
import { DocumentsProvider } from '../../../documents/providers/documents.provider.js';
import {
  getPcn874Totals,
  getVatReportSummaryRecords,
  transactionsFromVatReportRecords,
} from '../../helpers/pcn.helper.js';
import type { VatReportDocumentField } from '../../helpers/vat-report.helper.js';
import type { VatReportResultProto } from '../../types.js';
import { getVatRecords } from '../get-vat-records.resolver.js';

export const vatReport: ResolverFn<
  ResolversTypes['VatReportResult'],
  ResolversParentTypes['Query'],
  GraphQLModules.Context,
  Partial<QueryVatReportArgs>
> = async (_, args, { injector }, info) => {
  // Work out only what the operation reads: the screen asks for the charge lists of a section on
  // their own, when the section opens, and the records (with the summary) on their own.
  // Without a selection to read (a direct call), everything.
  const fields = info?.fieldNodes ? selectedFieldNames(info) : null;
  const includeRecords =
    !fields || ['income', 'expenses', 'summary'].some(field => fields.has(field));
  const includeChargeBuckets =
    !fields ||
    [
      'missingInfo',
      'otherCharges',
      'otherChargeGroups',
      'differentMonthDoc',
      'differentMonthDocGroups',
      'businessTrips',
    ].some(field => fields.has(field));
  return {
    ...(await getVatRecords(args, injector, { includeRecords, includeChargeBuckets })),
    // Kept on the parent so `summary` can tell whether the records cover the whole month.
    filters: args.filters,
  };
};

/** The fields the operation selects on the resolved field's result, through fragments too. */
function selectedFieldNames(info: GraphQLResolveInfo): Set<string> {
  const names = new Set<string>();
  const visit = (selectionSet: SelectionSetNode | undefined) => {
    for (const selection of selectionSet?.selections ?? []) {
      if (selection.kind === Kind.FIELD) {
        names.add(selection.name.value);
      } else if (selection.kind === Kind.INLINE_FRAGMENT) {
        visit(selection.selectionSet);
      } else {
        visit(info.fragments[selection.name.value]?.selectionSet);
      }
    }
  };
  for (const node of info.fieldNodes) {
    visit(node.selectionSet);
  }
  return names;
}

/**
 * Where each `differentMonthDoc` charge stands, worked out once per report: approval is on the
 * charge, a current ledger takes a ledger generation (`getChargeLedgerValidationStatus`).
 */
const miscGroupsByReport = new WeakMap<
  object,
  Promise<Map<string, ResolversTypes['VatReportMiscGroup']>>
>();

function miscGroups(
  report: VatReportResultProto,
  context: GraphQLModules.Context,
  info: GraphQLResolveInfo,
): Promise<Map<string, ResolversTypes['VatReportMiscGroup']>> {
  let groups = miscGroupsByReport.get(report);
  if (!groups) {
    groups = Promise.all(
      report.differentMonthDoc.map(async charge => {
        const [approved, ledgerDone] = [
          charge.accountant_status === 'APPROVED',
          (await getChargeLedgerValidationStatus(charge, context, info)) === 'VALID',
        ];
        const group: ResolversTypes['VatReportMiscGroup'] =
          approved && ledgerDone ? 'DONE' : approved || ledgerDone ? 'IN_PROGRESS' : 'TO_DO';
        return [charge.id, group] as const;
      }),
    ).then(entries => new Map(entries));
    miscGroupsByReport.set(report, groups);
  }
  return groups;
}

const otherCharges: VatReportResultResolvers['otherCharges'] = async (
  report,
  { group },
  context,
  info,
) => {
  if (!group) {
    return report.differentMonthDoc;
  }
  const groups = await miscGroups(report, context, info);
  return report.differentMonthDoc.filter(charge => groups.get(charge.id) === group);
};

const otherChargeGroups: VatReportResultResolvers['otherChargeGroups'] = async (
  report,
  _,
  context,
  info,
) => {
  const groups = [...(await miscGroups(report, context, info)).values()];
  return {
    toDo: groups.filter(group => group === 'TO_DO').length,
    inProgress: groups.filter(group => group === 'IN_PROGRESS').length,
    done: groups.filter(group => group === 'DONE').length,
  };
};

/** How many months after the reported one a payment or refund of its VAT is looked for. */
const VAT_PAYMENT_MONTHS_AFTER = 4;

export const vatReportResultMapper: VatReportResultResolvers = {
  otherCharges,
  otherChargeGroups,
  differentMonthDoc: otherCharges,
  differentMonthDocGroups: otherChargeGroups,
  // Charges with the VAT authority whose description names the month, read the way the monthly
  // VAT ledger reads it (`getMonthFromDescription`).
  vatPayments: async (report, _, { injector }) => {
    const ownerId = report.filters?.financialEntityId;
    const monthDate = report.filters?.monthDate;
    if (!ownerId || !monthDate) {
      return [];
    }
    const {
      authorities: { vatBusinessId },
    } = await injector.get(AdminContextProvider).getVerifiedAdminContext();
    if (!vatBusinessId) {
      return [];
    }
    const monthStart = startOfTimelessMonth(monthDate);
    const [year, month] = monthStart.split('-').map(Number);
    const lastMonth = new Date(Date.UTC(year, month - 1 + VAT_PAYMENT_MONTHS_AFTER, 1));
    const until = endOfTimelessMonth(
      timelessDateFromParts(lastMonth.getUTCFullYear(), lastMonth.getUTCMonth() + 1, 1),
    );
    const charges = await injector.get(ChargesProvider).getChargesByFilters({
      ownerIds: [ownerId],
      businessIds: [vatBusinessId],
      fromAnyDate: monthStart,
      toAnyDate: until,
    });
    const reportMonth = monthStart.slice(0, 7);
    return charges.filter(charge => {
      if (!charge.user_description) {
        return false;
      }
      const eventDate =
        charge.transactions_min_debit_date ?? charge.transactions_min_event_date ?? undefined;
      const months = getMonthFromDescription(charge.user_description, eventDate);
      return months?.some(vatMonth => vatMonth.slice(0, 7) === reportMonth) ?? false;
    });
  },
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

const MISSING_FIELD_REASONS: Record<VatReportDocumentField, VatReportIncompleteReason> = {
  amount: 'NO_AMOUNT',
  currency: 'NO_CURRENCY',
  date: 'NO_DATE',
};

/** A document the report left out, with the document and charge to fix and why. */
export const vatReportIncompleteDocumentMapper: VatReportIncompleteDocumentResolvers = {
  id: incomplete => incomplete.documentId,
  document: async (incomplete, _, { injector }) =>
    (await injector.get(DocumentsProvider).getDocumentsByIdLoader.load(incomplete.documentId)) ??
    null,
  charge: async (incomplete, _, { injector }) =>
    incomplete.chargeId
      ? ((await injector.get(ChargesProvider).getChargeByIdLoader.load(incomplete.chargeId)) ??
        null)
      : null,
  blocksFiling: incomplete => !incomplete.withoutMonth,
  reasons: incomplete => [
    ...incomplete.missingFields.map(field => MISSING_FIELD_REASONS[field]),
    ...(incomplete.problem ? [incomplete.problem] : []),
  ],
};
