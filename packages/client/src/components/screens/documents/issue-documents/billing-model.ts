import type { Currency } from '../../../../gql/schema-types.js';
import { formatTimelessDate, type TimelessDateString } from '../../../../helpers/dates.js';
import { t } from '../../../../i18n/index.js';
import type { BillingOverview_billing$data } from '../../../../relay/__generated__/BillingOverview_billing.graphql.js';
import type { PreviewDocumentInput } from '../../../common/forms/issue-document/types/document.js';
import { sumByCurrency, type CurrencyAmount } from '../../../contracts/contracts-model.js';
import { ISSUE_BLOCKER_TEXT } from '../../../contracts/issue-blocker-text.js';

export type ContractBilling = BillingOverview_billing$data['contracts'][number];

export type BillingGroups = {
  /** What still needs someone: to issue, to look at, or to fix first. */
  outstanding: ContractBilling[];
  issued: ContractBilling[];
  notDue: ContractBilling[];
};

export function groupBilling(contracts: readonly ContractBilling[]): BillingGroups {
  return {
    outstanding: contracts.filter(({ status }) => status !== 'ISSUED' && status !== 'NOT_DUE'),
    issued: contracts.filter(({ status }) => status === 'ISSUED'),
    notDue: contracts.filter(({ status }) => status === 'NOT_DUE'),
  };
}

export const canIssue = ({ status }: Pick<ContractBilling, 'status'>): boolean =>
  status === 'TO_ISSUE' || status === 'UNCLEAR';

/**
 * Whether a contract is in the batch before anyone touched it: the plain monthly ones. A yearly
 * bill, one that may have been issued already, and one with no amount, are for a person to add.
 */
export const isSelectedAtFirst = ({
  status,
  contract,
}: Pick<ContractBilling, 'status'> & {
  contract: Pick<ContractBilling['contract'], 'billingCycle' | 'amount'>;
}): boolean =>
  status === 'TO_ISSUE' && contract.billingCycle === 'MONTHLY' && contract.amount.raw > 0;

/** What a document bills, before VAT. */
export function draftAmount(draft: PreviewDocumentInput): CurrencyAmount {
  return {
    currency: draft.currency as Currency,
    raw: (draft.income ?? []).reduce((sum, { price, quantity }) => sum + price * quantity, 0),
  };
}

export const totalOf = (drafts: readonly PreviewDocumentInput[]): CurrencyAmount[] =>
  sumByCurrency(drafts.map(draftAmount));

export type BillingNote = { text: string; warning: boolean };

/** What to know about a contract before its document is issued. */
export function notesOf(billing: ContractBilling, issueMonth: string): BillingNote[] {
  const { contract, status, documents } = billing;
  const day = (date: string) => formatTimelessDate(date as TimelessDateString);
  const notes: BillingNote[] = [];
  const add = (text: string, warning = true) => notes.push({ text, warning });
  if (status === 'NOT_DUE') {
    add(
      contract.startDate > issueMonth
        ? t('Starts on {date}', { date: day(contract.startDate) })
        : t('Ended on {date}, and not billed since', { date: day(contract.endDate) }),
      false,
    );
    return notes;
  }
  if (status === 'ISSUED') {
    if (documents.length > 1) {
      add(t('Billed {count} times for this month', { count: documents.length }));
    }
    return notes;
  }
  if (status === 'BLOCKED' && contract.issueBlocker) {
    add(ISSUE_BLOCKER_TEXT[contract.issueBlocker]);
  }
  if (status === 'UNCLEAR') {
    add(t('May be billed already: look at the document before issuing another'));
  }
  if (contract.amount.raw === 0) {
    add(t('The contract has no amount: set one before issuing'));
  }
  if (contract.billingCycle === 'ANNUAL') {
    add(t('Yearly contract, from {date}', { date: day(contract.startDate) }), false);
  }
  if (contract.endDate < issueMonth) {
    add(t('Ended on {date}', { date: day(contract.endDate) }));
  }
  return notes;
}
