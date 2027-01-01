import type { ExpenseTypeRow } from '../employee-expenses/providers/expense-types.provider.js';
import type { Mapping } from './helpers/expense-types.helper.js';
import type { NetSuiteContext } from './helpers/netsuite-context.helper.js';
import type { NetSuiteListItem } from './helpers/netsuite-lists.helper.js';
import type { OpenPayable } from './helpers/pay-batch.helper.js';
import type { TravelReportLine, TravelReportTrip } from './helpers/travel-report.helper.js';
import type { NetSuiteDocumentRow } from './providers/netsuite-expense-documents.provider.js';
import type {
  NetSuitePaymentBatchRow,
  NetSuitePaymentItemRow,
} from './providers/netsuite-payments.provider.js';

export type * from './__generated__/types.js';
export type * from './__generated__/netsuite-links.types.js';
export type { stringArray } from './__generated__/netsuite-links.types.js';
export type * from './__generated__/netsuite-bank-feed.types.js';
export type * from './__generated__/netsuite-settings.types.js';
export type * from './__generated__/netsuite-expense-documents.types.js';
export type * from './__generated__/netsuite-payments.types.js';
// pgtyped writes these helpers into every file that uses them
export type { currency, NumberOrString } from './__generated__/netsuite-expense-documents.types.js';
export type { NetSuiteExpenseReport as NetSuiteExpenseReportProto } from './helpers/netsuite.helper.js';

/** What the `netSuiteAccount` query resolves to; its lists are read by field resolvers */
export type NetSuiteAccountProto = { id: string; accountId: string };
/** The settings and whose they are; the stored lists are read by field resolvers */
export type NetSuiteSettingsProto = NetSuiteContext;
export type NetSuiteExpenseMappingProto = { type: ExpenseTypeRow; mapping: Mapping | undefined };
export type NetSuiteEmployeeLinkProto = NetSuiteListItem & { employeeId: string | null };
export type NetSuiteDocumentProto = NetSuiteDocumentRow;
export type NetSuitePayableProto = OpenPayable;
export type NetSuitePaymentBatchProto = NetSuitePaymentBatchRow;
/** A line of a batch, with the NetSuite account it was made for */
export type NetSuitePaymentItemProto = NetSuitePaymentItemRow & { netsuite_account_id: string };
export type NetSuiteTravelReportLineProto = TravelReportLine;
export type NetSuiteTravelReportTripProto = TravelReportTrip &
  Pick<NetSuiteContext, 'ownerId' | 'localCurrency'>;
