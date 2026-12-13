import { describe, expect, it } from 'vitest';
import { IsracardCardsTransactionsListSchema } from '../isracard-cards-transactions-list-schema.js';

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
