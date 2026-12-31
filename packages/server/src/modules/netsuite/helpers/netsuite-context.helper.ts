import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import type { MasavTextEncoding } from '@accounter/masav-generator';
import type { Currency } from '../../../shared/enums.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { bookkeeper, bookReader } from '../../employee-expenses/helpers/callers.helper.js';
import {
  NetSuiteSettingsProvider,
  type NetSuiteSettingsRow,
} from '../providers/netsuite-settings.provider.js';
import { NetSuiteProvider } from '../providers/netsuite.provider.js';
import type {
  NetSuiteDueRule,
  NetSuiteExpenseTarget,
  NetSuitePayIn,
} from './expense-documents.helper.js';

/** How a business works with its NetSuite account, with the defaults where it chose nothing */
export type NetSuiteSettings = {
  expenseTarget: NetSuiteExpenseTarget;
  /** the subsidiary whose books this business is; null when the account has only one that matters */
  subsidiaryId: string | null;
  employeePayableAccountId: string | null;
  expenseReportFormId: string | null;
  journalFormId: string | null;
  paymentFormId: string | null;
  tripTaxCodeId: string | null;
  localTaxCodeId: string | null;
  approveOnSend: boolean;
  dueRule: NetSuiteDueRule;
  dueValue: number | null;
  payIn: NetSuitePayIn;
  rateMarkup: number;
  excessAccountId: string | null;
  paymentAccountId: string | null;
  vendorPayableAccountId: string | null;
  masavInstitutionCode: string | null;
  masavSenderCode: string | null;
  masavTextEncoding: MasavTextEncoding;
  listsRefreshedAt: Date | null;
};

export function toSettings(row: NetSuiteSettingsRow | null): NetSuiteSettings {
  return {
    expenseTarget: (row?.expense_target ?? 'EXPENSE_REPORT') as NetSuiteExpenseTarget,
    subsidiaryId: row?.subsidiary_id ?? null,
    employeePayableAccountId: row?.employee_payable_account_id ?? null,
    expenseReportFormId: row?.expense_report_form_id ?? null,
    journalFormId: row?.journal_form_id ?? null,
    paymentFormId: row?.payment_form_id ?? null,
    tripTaxCodeId: row?.trip_tax_code_id ?? null,
    localTaxCodeId: row?.local_tax_code_id ?? null,
    approveOnSend: row?.approve_on_send ?? false,
    dueRule: (row?.due_rule ?? 'SAME_DAY') as NetSuiteDueRule,
    dueValue: row?.due_value ?? null,
    payIn: (row?.pay_in ?? 'LOCAL') as NetSuitePayIn,
    rateMarkup: Number(row?.rate_markup ?? 0),
    excessAccountId: row?.excess_account_id ?? null,
    paymentAccountId: row?.payment_account_id ?? null,
    vendorPayableAccountId: row?.vendor_payable_account_id ?? null,
    masavInstitutionCode: row?.masav_institution_code ?? null,
    masavSenderCode: row?.masav_sender_code ?? null,
    masavTextEncoding: (row?.masav_text_encoding ?? 'MASAV_7BIT') as MasavTextEncoding,
    listsRefreshedAt: row?.lists_refreshed_at ?? null,
  };
}

/** Who works with which NetSuite account, and how */
export type NetSuiteContext = {
  ownerId: string;
  userId: string | null;
  accountId: string;
  localCurrency: Currency;
  settings: NetSuiteSettings;
};

/**
 * The connected NetSuite account of the current business and its settings. Fails when the caller is
 * not its owner or accountant, or when no NetSuite credentials are saved. `readsOnly` is for a
 * query that does not ask NetSuite anything, which a member who may only read the books can run.
 */
export async function netSuiteContext(
  injector: Injector,
  { readsOnly = false }: { readsOnly?: boolean } = {},
): Promise<NetSuiteContext> {
  const { businessId: ownerId, userId } = await bookReader(injector);
  const [accountId, row, { defaultLocalCurrency }] = await Promise.all([
    injector.get(NetSuiteProvider).getAccountId(),
    injector.get(NetSuiteSettingsProvider).getSettings(ownerId),
    injector.get(AdminContextProvider).getVerifiedAdminContext(),
  ]);
  if (!readsOnly) {
    // after the account, so that a business without one gets the same answer from every reader
    await bookkeeper(injector);
  }
  return {
    ownerId,
    userId,
    accountId,
    localCurrency: defaultLocalCurrency,
    settings: toSettings(row),
  };
}

export function badInput(message: string): GraphQLError {
  return new GraphQLError(message, { extensions: { code: 'BAD_USER_INPUT' } });
}

/** Nobody changes or removes what NetSuite may be taking at the same time */
export function onItsWay(): GraphQLError {
  return new GraphQLError(
    'This document is on its way to NetSuite at this moment, so try again in a few minutes',
    { extensions: { code: 'NETSUITE_DOCUMENT_ON_ITS_WAY' } },
  );
}

/** Something a person has to choose in the NetSuite settings before this can work */
export function notSetUp(message: string): GraphQLError {
  return new GraphQLError(message, { extensions: { code: 'NETSUITE_NOT_SET_UP' } });
}
