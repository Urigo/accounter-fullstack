import { describe, expect, it } from 'vitest';
import { dropIgnored } from '../filter-payload.js';
import { makeMaxAccount } from './fixtures/max.js';
import type { CalPayload } from '../payload-schemas/cal.schema.js';
import type { DiscountPayload } from '../payload-schemas/discount.schema.js';
import type { MaxPayload } from '../payload-schemas/max.schema.js';
import type { IsracardCardsTransactionsList } from '@accounter/modern-poalim-scraper';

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
          txnIsrael: [{ cardIndex: `${i}`, supplierName: 'Shop', dealSum: '100', fullPurchaseDate: '2024-01-01', purchaseDate: '2024-01-01', voucherNumber: '1', voucherNumberRatz: '1' }],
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
    transactions: [{ trnIntId: `${card}-1`, merchantName: 'Shop', trnPurchaseDate: '2024-01-01', trnAmt: 100, trnCurrencySymbol: 'ILS', trnType: 'normal', debCrdDate: '2024-01-05', amtBeforeConvAndIndex: 100, debCrdCurrencySymbol: 'ILS' }],
  }));
}

function makeMaxPayload(accounts: string[]): MaxPayload {
  return accounts.map(accountNumber => makeMaxAccount(accountNumber, [{ uid: `${accountNumber}-uid` }]));
}

// ── dropIgnored (the Accounts tab) ────────────────────────────────────────────

describe('dropIgnored', () => {
  it('drops ignored Isracard and Amex cards', () => {
    for (const type of ['isracard', 'amex'] as const) {
      const result = dropIgnored(type, makeIsracardPayload(['1111', '2222']), new Set(['2222']));
      expect(getCardsInPayload(result as IsracardCardsTransactionsList)).toEqual(['1111']);
    }
  });

  it('drops ignored Cal cards', () => {
    const result = dropIgnored('cal', makeCalPayload(['1234', '5678']), new Set(['1234']));
    expect((result as CalPayload).map(e => e.card)).toEqual(['5678']);
  });

  it('drops ignored Max accounts', () => {
    const result = dropIgnored('max', makeMaxPayload(['ACC1', 'ACC2']), new Set(['ACC2']));
    expect((result as MaxPayload).map(e => e.accountNumber)).toEqual(['ACC1']);
  });

  it('drops ignored Discount accounts', () => {
    const payload = [{ accountNumber: '111' }, { accountNumber: '222' }] as unknown as DiscountPayload;
    const result = dropIgnored('discount', payload, new Set(['111']));
    expect((result as DiscountPayload).map(e => e.accountNumber)).toEqual(['222']);
  });

  it('drops an Isracard or Amex card index with no card number, even with nothing ignored', () => {
    for (const type of ['isracard', 'amex'] as const) {
      const payload = makeIsracardPayload(['1111', '2222']);
      payload.CardsTransactionsListBean.cardNumberList[1] = 'no number';
      const result = dropIgnored(type, payload, new Set());
      expect(getCardsInPayload(result as IsracardCardsTransactionsList)).toEqual(['1111']);
    }
  });

  it('returns the payload as is when nothing is ignored', () => {
    const payload = makeCalPayload(['1234']);
    expect(dropIgnored('cal', payload, new Set())).toBe(payload);
  });
});
