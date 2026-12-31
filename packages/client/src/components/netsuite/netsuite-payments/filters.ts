import { formatTimelessDateString, type TimelessDateString } from '../../../helpers/dates.js';
import type { NetsuitePaymentsQuery$variables } from '../../../relay/__generated__/NetsuitePaymentsQuery.graphql.js';
import type { PayableKind } from './payment-model.js';

/** What the payments screen shows, kept in the address. */

export type PaymentsTab = 'open' | 'batches';

export type PaymentsFilters = {
  tab: PaymentsTab;
  dueBy: TimelessDateString;
  /** The day the money moves, which decides how much tax is withheld */
  payOn: TimelessDateString;
  kind: PayableKind;
  search: string;
};

export const PAYMENTS_PARAMS = {
  tab: 'show',
  dueBy: 'due',
  payOn: 'pay',
  kind: 'to',
  search: 'q',
} as const;

function dateOr(value: string | null, other: TimelessDateString): TimelessDateString {
  return value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? (value as TimelessDateString) : other;
}

export function readPaymentsFilters(
  params: URLSearchParams,
  today: TimelessDateString = formatTimelessDateString(new Date()),
): PaymentsFilters {
  const kind = params.get(PAYMENTS_PARAMS.kind);
  return {
    tab: params.get(PAYMENTS_PARAMS.tab) === 'batches' ? 'batches' : 'open',
    dueBy: dateOr(params.get(PAYMENTS_PARAMS.dueBy), today),
    payOn: dateOr(params.get(PAYMENTS_PARAMS.payOn), today),
    kind: kind === 'vendors' || kind === 'employees' ? kind : 'all',
    search: params.get(PAYMENTS_PARAMS.search) ?? '',
  };
}

export function paymentsVariables({
  dueBy,
  payOn,
}: PaymentsFilters): NetsuitePaymentsQuery$variables {
  return { dueBy, payOn };
}
