type DepositNameTransaction = {
  eventDate: string;
  effectiveDate?: string | null;
  amount: { currency: string };
  account?: { number?: string | null } | null;
};

/**
 * Suggests a name for a deposit created from a charge, shaped
 * `{currencyCode}-{date} ({accountNumber})`, e.g. `ILS-2026-01-01 (123456)`.
 *
 * The currency and account are those shared by all the charge's transactions. The
 * date is `openDate` when given (the server's suggestion, which looks back at
 * earlier deposit money not yet assigned to a deposit), else the transactions'
 * earliest debit date (falling back to the event date). Returns an empty string
 * when there is no transaction or they span several currencies; the account part
 * is left out when the transactions have no single account number.
 */
export function suggestDepositName(
  transactions: readonly DepositNameTransaction[],
  openDate?: string | null,
): string {
  if (transactions.length === 0) {
    return '';
  }

  const currencies = new Set(transactions.map(t => t.amount.currency));
  if (currencies.size !== 1) {
    return '';
  }
  const [currency] = currencies;

  let date: string | null = openDate ?? null;
  for (const t of transactions) {
    const transactionDate = t.effectiveDate ?? t.eventDate;
    if (transactionDate && (!date || transactionDate < date)) {
      date = transactionDate;
    }
  }

  const accountNumbers = new Set(
    transactions.map(t => t.account?.number?.trim()).filter((n): n is string => !!n),
  );
  const accountNumber = accountNumbers.size === 1 ? [...accountNumbers][0] : null;

  const base = date ? `${currency}-${date}` : currency;
  return accountNumber ? `${base} (${accountNumber})` : base;
}
