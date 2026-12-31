import { isValidIsraeliId, type MasavCreditFileInput } from '@accounter/masav-generator';
import { Currency } from '../../../shared/enums.js';
import { roundToAgorot } from '../../../shared/helpers/index.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import type { NetSuiteRecordBody } from '../../app-providers/netsuite/netsuite-client.provider.js';
import type { NetSuitePaymentItemRow } from '../providers/netsuite-payments.provider.js';
import type { NetSuitePayable, NetSuitePayee } from './payables.helper.js';

/**
 * Paying open NetSuite bills and expenses in one bank transfer: what can go in the file, how much
 * tax is withheld, and what NetSuite is told afterwards. Pure: everything it needs is passed in.
 */

/** How a batch is paid: with a MASAV file, or another way that Accounter makes no file for */
export type NetSuitePaymentMethod = 'MASAV' | 'OTHER';

/** What keeps something out of a MASAV file, or needs a second look before it is paid */
export type PayableProblem =
  | 'IN_ANOTHER_BATCH'
  | 'ALREADY_PAID'
  | 'OTHER_CURRENCY'
  | 'OTHER_METHOD'
  | 'NO_BANK_ACCOUNT'
  | 'NO_TAX_ID'
  | 'CERTIFICATE_UNREADABLE';

/** A payment method of the Israeli localization that pays with a file */
const FILE_METHOD = /eft|masav|מס"ב|מסב/i;

/**
 * Whether an employee already got money back that NetSuite does not know of: with a bank transfer, a
 * salary, or as somebody marked it here. `paidBack` are the expenses in the payable that are paid.
 * What was spent in another currency cannot be compared, so any payment in NetSuite counts for it.
 */
export function isPaidElsewhere(
  payable: Pick<NetSuitePayable, 'total' | 'open' | 'currency'>,
  paidBack: ReadonlyArray<{ amount: string; currency: string }>,
): boolean {
  if (paidBack.length === 0) {
    return false;
  }
  const inNetSuite = roundToAgorot(payable.total - payable.open);
  return paidBack.every(({ currency }) => currency === payable.currency)
    ? inNetSuite < roundToAgorot(paidBack.reduce((sum, { amount }) => sum + Number(amount), 0))
    : inNetSuite <= 0;
}

export function payableProblems(
  payable: Pick<NetSuitePayable, 'currency' | 'type'>,
  payee: NetSuitePayee | undefined,
  known: { isInAnotherBatch: boolean; isPaidElsewhere: boolean },
): PayableProblem[] {
  const problems: PayableProblem[] = [];
  if (known.isInAnotherBatch) {
    problems.push('IN_ANOTHER_BATCH');
  }
  if (known.isPaidElsewhere) {
    problems.push('ALREADY_PAID');
  }
  if (payable.currency !== Currency.Ils) {
    problems.push('OTHER_CURRENCY');
  }
  if (payee?.paymentMethod && !FILE_METHOD.test(payee.paymentMethod)) {
    problems.push('OTHER_METHOD');
  }
  if (!payee?.bankCode || !payee.branchNumber || !payee.accountNumber) {
    problems.push('NO_BANK_ACCOUNT');
  }
  if (!payee?.taxId || !isValidIsraeliId(payee.taxId)) {
    problems.push('NO_TAX_ID');
  }
  if (payable.type !== 'EXPENSE_REPORT' && payee?.withholdingCertificates === null) {
    problems.push('CERTIFICATE_UNREADABLE');
  }
  return problems;
}

/**
 * The rate a vendor's withholding group stands for, in percent. NetSuite's groups are named after
 * their rate (`WHT30`), and a group that names none withholds nothing until a person says so.
 */
export function withholdingRateOf(group: string | null): number {
  const rate = Number(/\d+(?:\.\d+)?/.exec(group ?? '')?.[0] ?? 0);
  return rate <= 100 ? rate : 0;
}

/** How much tax is withheld from someone, and what says so */
export type Withholding = {
  /** percent */
  rate: number;
  /** The last day of the certificate: of the one that sets the rate, or of the last that ended */
  certificateUntil: TimelessDateString | null;
  /** The withholding group, when it is what sets the rate */
  group: string | null;
};

/**
 * What is withheld on a payment date, as NetSuite's own payment page has it: the rate of the
 * vendor's certificate that is valid that day, and without one the rate of their group. What an
 * employee spent is only paid back, so nothing is withheld from it.
 */
export function withholdingOn(
  {
    type,
    payee,
  }: Pick<NetSuitePayable, 'type'> & {
    payee: Pick<NetSuitePayee, 'withholdingCertificates' | 'withholdingGroup'> | undefined;
  },
  day: TimelessDateString,
): Withholding {
  if (type === 'EXPENSE_REPORT') {
    return { rate: 0, certificateUntil: null, group: null };
  }
  const latestFirst = (payee?.withholdingCertificates ?? []).toSorted((a, b) =>
    (b.fromDate ?? '').localeCompare(a.fromDate ?? ''),
  );
  const valid = latestFirst.find(
    ({ fromDate, toDate }) => (!fromDate || fromDate <= day) && (!toDate || toDate >= day),
  );
  if (valid) {
    return { rate: valid.rate, certificateUntil: valid.toDate, group: null };
  }
  const ended = latestFirst
    .flatMap(({ toDate }) => (toDate && toDate < day ? [toDate] : []))
    .toSorted();
  return {
    rate: withholdingRateOf(payee?.withholdingGroup ?? null),
    certificateUntil: ended.at(-1) ?? null,
    group: payee?.withholdingGroup ?? null,
  };
}

/** The tax is taken out of the whole amount, VAT included, as NetSuite's own payment page does */
export function withhold(gross: number, ratePercent: number): { amount: number; withheld: number } {
  const withheld = roundToAgorot((gross * ratePercent) / 100);
  return { amount: roundToAgorot(gross - withheld), withheld };
}

/** The payments of a batch that NetSuite keeps as one: to one payee, on one account and currency */
export type PlannedPayment = {
  externalId: string;
  entityId: string;
  payableAccountId: string;
  currency: string;
  items: NetSuitePaymentItemRow[];
};

export function planPayments(
  batchId: string,
  externalIdPrefix: string,
  items: readonly NetSuitePaymentItemRow[],
): PlannedPayment[] {
  const groups = Map.groupBy(items, item =>
    [item.entity_id, item.payable_account_id, item.currency].join('-'),
  );
  return [...groups].map(([key, group]) => ({
    externalId: `${externalIdPrefix}pay-${batchId}-${key}`,
    entityId: group[0]!.entity_id,
    payableAccountId: group[0]!.payable_account_id,
    currency: group[0]!.currency,
    items: group,
  }));
}

const ref = (id: string) => ({ id });

/**
 * A NetSuite bill payment. The tax that was withheld is the discount of each line, which is what
 * the Israeli report on withheld tax adds up. The name of the batch and the total withheld are also
 * on the header, for people to see; NetSuite keeps those two on the Israeli form only.
 */
export function vendorPaymentBody(
  payment: PlannedPayment,
  params: {
    batchName: string;
    paymentAccountId: string;
    formId: string | null;
    currencyId: string;
    date: TimelessDateString;
  },
): NetSuiteRecordBody {
  const withheld = roundToAgorot(
    payment.items.reduce((sum, item) => sum + Number(item.withholding_amount), 0),
  );
  return {
    ...(params.formId ? { customForm: ref(params.formId) } : {}),
    entity: ref(payment.entityId),
    apAcct: ref(payment.payableAccountId),
    account: ref(params.paymentAccountId),
    currency: ref(params.currencyId),
    tranDate: params.date,
    memo: params.batchName,
    custbody_il_eft_name: params.batchName,
    ...(withheld > 0 ? { custbody_il_wht_totalamount: withheld } : {}),
    apply: {
      items: payment.items.map(item => ({
        doc: ref(item.transaction_id),
        // a journal entry can owe several people, each on a line of its own
        ...(item.transaction_type === 'JOURNAL_ENTRY' && item.transaction_line !== null
          ? { line: item.transaction_line }
          : {}),
        apply: true,
        amount: Number(item.amount),
        ...(Number(item.withholding_amount) > 0 ? { disc: Number(item.withholding_amount) } : {}),
      })),
    },
  };
}

/** The transfers of a batch, one for each payee however many bills it pays */
export function masavInput(params: {
  institutionCode: string;
  senderCode: string;
  businessName: string;
  paymentDate: TimelessDateString;
  today: TimelessDateString;
  items: readonly NetSuitePaymentItemRow[];
}): MasavCreditFileInput {
  const payees = Map.groupBy(params.items, item =>
    [item.entity_id, item.bank_code, item.branch_number, item.account_number].join('-'),
  );
  return {
    institution: {
      institutionCode: params.institutionCode,
      senderCode: params.senderCode,
      name: params.businessName.slice(0, 30),
    },
    paymentDate: params.paymentDate,
    creationDate: params.today < params.paymentDate ? params.today : params.paymentDate,
    payments: [...payees.values()].map(items => {
      const [payee] = items as [NetSuitePaymentItemRow];
      return {
        beneficiaryName: payee.legal_name ?? payee.entity_name,
        beneficiaryId: payee.tax_id ?? '',
        bankCode: payee.bank_code ?? '',
        branchCode: payee.branch_number ?? '',
        accountNumber: (payee.account_number ?? '').replaceAll(/\D/g, ''),
        amountAgorot: Math.round(items.reduce((sum, item) => sum + Number(item.amount), 0) * 100),
        reference: payee.entity_id,
      };
    }),
  };
}
