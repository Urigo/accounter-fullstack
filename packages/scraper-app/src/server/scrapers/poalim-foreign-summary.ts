/** The shape of a foreign statement this summary reads: one entry per currency. */
type BankMessage = { messageCode?: number | null; messageDescription?: string | null };

type ForeignStatementLike = {
  balancesAndLimitsDataList?: ReadonlyArray<{
    currencySwiftCode?: string | null;
    currencyCode?: number | null;
    transactions?: readonly unknown[] | null;
    transactionResultCode?: number | null;
    retrievalMinDate?: number | null;
    retrievalMaxDate?: number | null;
    messages?: readonly BankMessage[] | null;
  }> | null;
  metadata?: { messages?: readonly BankMessage[] | null } | null;
} | null;

/** What the bank says about how it answered, which is all there is to go on when no rows came. */
function describeBankAnswer(statement: NonNullable<ForeignStatementLike>): string {
  const entries = statement.balancesAndLimitsDataList ?? [];
  const distinct = (values: Array<string | null>) => [
    ...new Set(values.filter((value): value is string => !!value)),
  ];
  const message = (m: BankMessage) =>
    [m.messageCode, m.messageDescription?.trim()].filter(v => v != null && v !== '').join(' ');
  const parts = [
    `result codes ${distinct(entries.map(e => (e.transactionResultCode == null ? null : String(e.transactionResultCode)))).join('/') || 'none'}`,
    `retrieval ${distinct(entries.map(e => (e.retrievalMinDate || e.retrievalMaxDate ? `${e.retrievalMinDate ?? '?'}-${e.retrievalMaxDate ?? '?'}` : null))).join('/') || 'none'}`,
  ];
  const messages = distinct([
    ...(statement.metadata?.messages ?? []).map(message),
    ...entries.flatMap(e => (e.messages ?? []).map(message)),
  ]);
  if (messages.length > 0) {
    parts.push(`messages: ${messages.join(' | ')}`);
  }
  return parts.join('; ');
}

export type ForeignStatementSummary = {
  /** Transactions over all currencies */
  total: number;
  /** "USD 560, EUR 83", or what the bank sent instead of a statement */
  description: string;
  /** Set when the statement has no transactions at all, which the run should point out */
  warning?: string;
};

/**
 * Counts the transactions of a Poalim foreign statement per currency. An empty statement is not an
 * error, since an account may have had no foreign activity, but it is reported: a statement the
 * bank returned empty looks exactly like one that was never read.
 */
export function summarizeForeignStatement(
  statement: ForeignStatementLike,
  { accountId, range }: { accountId: string; /** e.g. "last 12 months" */ range: string },
): ForeignStatementSummary {
  const entries = statement?.balancesAndLimitsDataList;
  if (!entries) {
    return {
      total: 0,
      description: statement ? 'a response without a currency list' : 'no response',
      warning: `The bank sent no foreign currency statement for account ${accountId} (${range})`,
    };
  }

  const perCurrency = entries.map(entry => ({
    currency: entry.currencySwiftCode || String(entry.currencyCode ?? '?'),
    count: entry.transactions?.length ?? 0,
  }));
  const total = perCurrency.reduce((sum, { count }) => sum + count, 0);
  const description =
    perCurrency.map(({ currency, count }) => `${currency} ${count}`).join(', ') || 'no currencies';

  return {
    total,
    description: total === 0 ? `${description} (${describeBankAnswer(statement)})` : description,
    ...(total === 0
      ? {
          warning: `The bank's foreign currency statement for account ${accountId} (${range}) has no transactions in any currency (${description}). If the account had foreign activity in that range, the statement was not read`,
        }
      : {}),
  };
}
