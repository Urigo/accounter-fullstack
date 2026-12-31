import { describe, expect, it } from 'vitest';
import { abroadTxn, israelTxn, isracardMonth } from '../../__tests__/helpers/isracard-month.js';
import {
  IsracardCardsTransactionsListSchema,
  validateCardsTransactionsList,
} from '../isracard-cards-transactions-list-schema.js';

// Only the year matters here, so the rest of the response is left out and its issues are ignored.
function yearIssues(year: unknown) {
  const result = IsracardCardsTransactionsListSchema.safeParse({
    CardsTransactionsListBean: { year },
  });
  return (result.error?.issues ?? []).filter(
    issue => issue.path.join('.') === 'CardsTransactionsListBean.year',
  );
}

describe('IsracardCardsTransactionsListSchema year', () => {
  it.each(['2010', '2026', '2027', '2035'])('accepts %s', year => {
    expect(yearIssues(year)).toEqual([]);
  });

  it.each(['27', '20270', 'abcd', 2027])('rejects %s', year => {
    expect(yearIssues(year)).not.toEqual([]);
  });
});

describe('validateCardsTransactionsList', () => {
  type Index = { CurrentCardTransactions: { txnIsrael?: unknown[]; txnAbroad?: unknown[] }[] };

  /** How many deals each card has in the result, by the card's place. */
  const dealsOf = (data: unknown) => {
    const { CardsTransactionsListBean: bean } = data as {
      CardsTransactionsListBean: Record<string, Index>;
    };
    return Object.keys(bean)
      .filter(key => /^Index\d+$/.test(key))
      .map(
        key =>
          bean[key]!.CurrentCardTransactions.flatMap(c => [
            ...(c.txnIsrael ?? []),
            ...(c.txnAbroad ?? []),
          ]).length,
      );
  };

  it('returns a month with nothing unexpected as it came', () => {
    const raw = isracardMonth([{ israel: [israelTxn()], abroad: [abroadTxn()] }, {}]);

    expect(validateCardsTransactionsList(raw)).toEqual({
      data: raw,
      isValid: true,
      errors: null,
      unreadCards: [],
    });
  });

  it('leaves out the card with something unexpected, names the field, and keeps the others', () => {
    const { data, isValid, errors, unreadCards } = validateCardsTransactionsList(
      isracardMonth([
        { israel: [israelTxn()] },
        { abroad: [abroadTxn(), abroadTxn({ currencyId: 'GBP' })], israel: [israelTxn()] },
        { abroad: [abroadTxn(), abroadTxn()] },
      ]),
    );

    const line =
      'CardsTransactionsListBean.Index1.CurrentCardTransactions[0].txnAbroad[1].currencyId: ' +
      'Invalid option: expected one of "NIS"|"USD"|"EUR" (got "GBP")';
    expect(isValid).toBe(false);
    expect(dealsOf(data)).toEqual([1, 0, 2]);
    expect(errors).toEqual([line]);
    expect(unreadCards).toEqual([{ index: 1, errors: [line] }]);
  });

  it('keeps each card’s problems apart, a repeated one on one line', () => {
    const newField = { newField: 'x' };
    const { errors, unreadCards } = validateCardsTransactionsList(
      isracardMonth([
        { israel: [israelTxn(newField), israelTxn(newField)] },
        { israel: [israelTxn({ solek: 'Z' })] },
      ]),
    );

    expect(unreadCards).toEqual([
      { index: 0, errors: [expect.stringMatching(/txnIsrael\[0,1\]\.newField: unrecognized key/)] },
      { index: 1, errors: [expect.stringMatching(/txnIsrael\[0\]\.solek: .*\(got "Z"\)$/)] },
    ]);
    expect(errors).toEqual(unreadCards.flatMap(card => card.errors));
  });

  it('tells a card’s problems from the rest of the month, however many it has', () => {
    const newFields = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`new${i}`, null]));
    const { errors, unreadCards } = validateCardsTransactionsList(
      isracardMonth([{ israel: [israelTxn(newFields)] }, { totals: { totalDollar: '12.00' } }]),
    );

    expect(unreadCards[0]!.errors.at(-1)).toBe('…and 10 more lines (10 issues)');
    expect(errors!.filter(line => !unreadCards[0]!.errors.includes(line))).toEqual([
      'CardsTransactionsListBean.card1[0].totalDollar: Invalid input: expected "0"',
    ]);
  });

  it('never shows what a deal says, or a holder’s ID number', () => {
    const raw = isracardMonth([
      { israel: [israelTxn({ supplierId: 'Private Name', paymentSum: 987.65, city: 'Secret' })] },
    ]);
    const holders = {
      ...raw.CardsTransactionsListBean,
      id123456789: [{ totalNis: 987.65 }],
      id987654321: [{ totalNis: 987.65 }],
    };
    const { errors } = validateCardsTransactionsList({
      ...raw,
      CardsTransactionsListBean: holders,
    });

    const text = errors!.join('\n');
    expect(text).toContain('txnIsrael[0].paymentSum: Invalid input: expected string, received number');
    expect(errors!.filter(line => line.includes('.id*[0].totalNis: '))).toHaveLength(1);
    expect(text).not.toMatch(/Private Name|987\.65|Secret|123456789|987654321/);
  });

  it('reports a total it does not know, and leaves nothing out for it', () => {
    const { data, isValid, errors, unreadCards } = validateCardsTransactionsList(
      isracardMonth([{ israel: [israelTxn()], totals: { totalDollar: '12.00' } }]),
    );

    expect(isValid).toBe(false);
    expect(dealsOf(data)).toEqual([1]);
    expect(unreadCards).toEqual([]);
    expect(errors).toEqual([
      'CardsTransactionsListBean.card0[0].totalDollar: Invalid input: expected "0"',
    ]);
  });

  it('takes a purchase made in any currency', () => {
    const raw = isracardMonth([{ abroad: [abroadTxn({ currentPaymentCurrency: 'PER' })] }]);

    expect(validateCardsTransactionsList(raw).isValid).toBe(true);
  });

  it('fails the month for something unexpected of its own, and still names what its cards have', () => {
    const { data, isValid, errors } = validateCardsTransactionsList(
      isracardMonth([{ israel: [israelTxn({ solek: 'Z' })] }], { newField: null, payDay: '99' }),
    );

    expect(data).toBeNull();
    expect(isValid).toBe(false);
    expect(errors).toEqual([
      expect.stringContaining('Index0.CurrentCardTransactions[0].txnIsrael[0].solek'),
      expect.stringMatching(/^CardsTransactionsListBean\.payDay: Invalid option/),
      'CardsTransactionsListBean.newField: unrecognized key',
    ]);
  });

  it.each([
    [null, '(response): Invalid input: expected object, received null'],
    [{ Header: { Status: '1', Message: null } }, 'CardsTransactionsListBean: Invalid input: expected object, received undefined'],
  ])('fails an answer with no month in it: %j', (raw, line) => {
    expect(validateCardsTransactionsList(raw)).toEqual({
      data: null,
      isValid: false,
      errors: [line],
      unreadCards: [],
    });
  });
});
