import type { IsracardCardsTransactionsList } from '@accounter/modern-poalim-scraper';
import { describe, expect, it } from 'vitest';
import { dropIgnoredAccounts } from '../filter-payload.js';
import type { CalPayload } from '../payload-schemas/cal.schema.js';
import type { MaxPayload } from '../payload-schemas/max.schema.js';
import { makeMaxAccount } from './fixtures/max.js';

// ── Helpers ────────────────────────────────────────────────────────────────────

function makeIsracardPayload(cards: string[]): IsracardCardsTransactionsList {
  const bean: Record<string, unknown> = {};
  bean.cardNumberList = cards.map(c => `card ${c}`);
  cards.forEach((card, i) => {
    bean[`Index${i}`] = {
      '@AllCards': card,
      CurrentCardTransactions: [
        {
          '@cardTransactions': card,
          txnIsrael: [
            {
              cardIndex: `${i}`,
              supplierName: 'Shop',
              dealSum: '100',
              fullPurchaseDate: '2024-01-01',
              purchaseDate: '2024-01-01',
              voucherNumber: '1',
              voucherNumberRatz: '1',
            },
          ],
          txnAbroad: [],
        },
      ],
    };
  });
  return {
    Header: { Status: '1', Message: null },
    CardsTransactionsListBean: bean as IsracardCardsTransactionsList['CardsTransactionsListBean'],
  };
}

function getCardsInPayload(payload: IsracardCardsTransactionsList): string[] {
  const bean = payload.CardsTransactionsListBean;
  return Object.keys(bean)
    .filter(k => /^Index\d+$/.test(k))
    .flatMap(k => {
      const idx = bean[k] as { CurrentCardTransactions: Array<{ '@cardTransactions': string }> };
      return idx.CurrentCardTransactions.map(c => c['@cardTransactions']);
    });
}

function makeCalPayload(cards: string[]): CalPayload {
  return cards.map(card => ({
    card,
    month: '2024-01',
    transactions: [
      {
        trnIntId: `${card}-1`,
        merchantName: 'Shop',
        trnPurchaseDate: '2024-01-01',
        trnAmt: 100,
        trnCurrencySymbol: 'ILS',
        trnType: 'normal',
        debCrdDate: '2024-01-05',
        amtBeforeConvAndIndex: 100,
        debCrdCurrencySymbol: 'ILS',
      },
    ],
  }));
}

function makeMaxPayload(accounts: string[]): MaxPayload {
  return accounts.map(accountNumber =>
    makeMaxAccount(accountNumber, [{ uid: `${accountNumber}-uid` }]),
  );
}

const ignored = (...ids: string[]) => new Set(ids);

// ── Isracard / Amex ────────────────────────────────────────────────────────────

describe('dropIgnoredAccounts — isracard', () => {
  it('removes the Index entries of an ignored card', () => {
    const payload = makeIsracardPayload(['1234', '5678']);
    const result = dropIgnoredAccounts('isracard', payload, ignored('1234'));
    expect(getCardsInPayload(result as IsracardCardsTransactionsList)).toEqual(['5678']);
  });

  it('keeps everything when nothing is ignored', () => {
    const payload = makeIsracardPayload(['1234', '5678']);
    const result = dropIgnoredAccounts('isracard', payload, ignored());
    expect(result).toBe(payload);
  });

  it('keeps the header and the cardNumberList', () => {
    const payload = makeIsracardPayload(['1234', '5678']);
    const result = dropIgnoredAccounts(
      'amex',
      payload,
      ignored('5678'),
    ) as IsracardCardsTransactionsList;
    expect(result.Header).toEqual(payload.Header);
    expect(result.CardsTransactionsListBean.cardNumberList).toEqual(
      payload.CardsTransactionsListBean.cardNumberList,
    );
  });
});

// ── Cal ────────────────────────────────────────────────────────────────────────

describe('dropIgnoredAccounts — cal', () => {
  it('removes entries of an ignored card', () => {
    const payload = makeCalPayload(['1234', '5678']);
    const result = dropIgnoredAccounts('cal', payload, ignored('1234')) as CalPayload;
    expect(result.map(e => e.card)).toEqual(['5678']);
  });

  it('keeps all entries when nothing is ignored', () => {
    const payload = makeCalPayload(['1234', '5678']);
    const result = dropIgnoredAccounts('cal', payload, ignored()) as CalPayload;
    expect(result).toHaveLength(2);
  });
});

// ── Max ────────────────────────────────────────────────────────────────────────

describe('dropIgnoredAccounts — max', () => {
  it('removes entries of an ignored account', () => {
    const payload = makeMaxPayload(['ACC1', 'ACC2']);
    const result = dropIgnoredAccounts('max', payload, ignored('ACC1')) as MaxPayload;
    expect(result.map(e => e.accountNumber)).toEqual(['ACC2']);
  });

  it('keeps all entries when nothing is ignored', () => {
    const payload = makeMaxPayload(['ACC1', 'ACC2']);
    const result = dropIgnoredAccounts('max', payload, ignored()) as MaxPayload;
    expect(result).toHaveLength(2);
  });
});

// ── Sources filtered elsewhere ─────────────────────────────────────────────────

describe('dropIgnoredAccounts — sources filtered elsewhere', () => {
  it('leaves poalim payloads alone (filtered in the scraper before fetch)', () => {
    const payload = makeCalPayload(['1234']) as unknown as Parameters<
      typeof dropIgnoredAccounts
    >[1];
    expect(dropIgnoredAccounts('poalim', payload, ignored('1234'))).toBe(payload);
  });
});
