/** What a movement needs for its running balances. */
interface Movement {
  amount: { raw: number };
  foreignAmount?: { raw: number; currency: string } | null;
}

/**
 * Adds the running balances of an account card to its movements, which come in the order they are
 * shown. The local currency balance starts at the account's opening balance (zero when the card has
 * none), so the last one is the closing balance. The server gives no opening balance in a foreign
 * currency: those balances are the movement of the period alone.
 */
export function withRunningBalances<T extends Movement>(
  movements: readonly T[],
  openingBalance: number,
  foreignCurrencies: readonly string[],
): Array<T & { ilsBalance: number; [currencyBalance: string]: number }> {
  let ilsBalance = openingBalance;
  const foreignBalances = new Map(foreignCurrencies.map(currency => [currency, 0]));

  return movements.map(movement => {
    ilsBalance += movement.amount.raw;
    const foreign = movement.foreignAmount;
    if (foreign && foreignBalances.has(foreign.currency)) {
      foreignBalances.set(
        foreign.currency,
        (foreignBalances.get(foreign.currency) ?? 0) + (foreign.raw ?? 0),
      );
    }
    return {
      ...movement,
      ilsBalance,
      ...Object.fromEntries(
        [...foreignBalances].map(([currency, balance]) => [
          `${currency.toLowerCase()}Balance`,
          balance,
        ]),
      ),
    } as T & { ilsBalance: number; [currencyBalance: string]: number };
  });
}
