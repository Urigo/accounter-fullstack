import type { IsracardCardsTransactionsList } from '@accounter/modern-poalim-scraper';
import type { SourceType, ValidatedPayload } from './check-accounts.js';
import type { CalPayload } from './payload-schemas/cal.schema.js';
import type { DiscountPayload } from './payload-schemas/discount.schema.js';
import type { MaxPayload } from './payload-schemas/max.schema.js';

/**
 * Removes every entry that belongs to an account the Accounts tab marked ignored, so none of it
 * reaches the upload. The identifiers must match `extractAccountIdentifiers` for the same type.
 *
 * Poalim is not handled here: its accounts are filtered in the scraper, before any fetch.
 * Otsar HaHayal is filtered in websocket.ts, where its payload is built.
 */
export function dropIgnoredAccounts(
  type: SourceType,
  payload: ValidatedPayload,
  ignored: ReadonlySet<string>,
): ValidatedPayload {
  if (ignored.size === 0) return payload;

  switch (type) {
    case 'isracard':
    case 'amex': {
      const p = payload as IsracardCardsTransactionsList;
      const bean = p.CardsTransactionsListBean;
      const allCards = bean.cardNumberList.map(c => c.match(/\d{4}/)?.[0]);

      const filteredBean: Record<string, unknown> = {};
      for (const [key, val] of Object.entries(bean)) {
        if (/^Index\d+$/.test(key)) {
          const card = allCards[Number(key.slice(5))]; // 'Index0' → 0 → cardNumberList[0]
          if (card && ignored.has(card)) {
            continue;
          }
        }
        filteredBean[key] = val;
      }

      return {
        ...p,
        CardsTransactionsListBean:
          filteredBean as IsracardCardsTransactionsList['CardsTransactionsListBean'],
      };
    }

    case 'cal': {
      const p = payload as CalPayload;
      return p.filter(e => !ignored.has(e.card));
    }

    case 'max': {
      const p = payload as MaxPayload;
      return p.filter(e => !ignored.has(e.accountNumber));
    }

    case 'discount': {
      const p = payload as DiscountPayload;
      return p.filter(e => !ignored.has(e.accountNumber));
    }

    case 'poalim':
    case 'otsar-hahayal':
    case 'otsar-hahayal-credit-card':
      return payload;
  }
}
