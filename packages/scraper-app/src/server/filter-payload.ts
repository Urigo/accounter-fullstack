import type { IsracardCardsTransactionsList } from '@accounter/modern-poalim-scraper';
import type { SourceType, ValidatedPayload } from './check-accounts.js';
import type { CalPayload } from './payload-schemas/cal.schema.js';
import type { DiscountPayload } from './payload-schemas/discount.schema.js';
import type { MaxPayload } from './payload-schemas/max.schema.js';

function dropIgnoredIsracardAmex(
  payload: IsracardCardsTransactionsList,
  ignored: ReadonlySet<string>,
): IsracardCardsTransactionsList {
  const bean = payload.CardsTransactionsListBean;
  const allCards = bean.cardNumberList.map(c => c.match(/\d{4}/)?.[0]);

  const filteredBean: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(bean)) {
    if (/^Index\d+$/.test(key)) {
      const card = allCards[Number(key.slice(5))]; // 'Index0' → 0 → cardNumbers[0]
      if (!card || ignored.has(card)) {
        continue;
      }
    }
    filteredBean[key] = val;
  }

  return {
    ...payload,
    CardsTransactionsListBean:
      filteredBean as IsracardCardsTransactionsList['CardsTransactionsListBean'],
  };
}

/**
 * Drops the accounts and cards the user ignored in the Accounts tab from a card source's
 * payload, by the same identifiers the Accounts tab knows them by (`extractAccountIdentifiers`).
 * Those sources read every card in one call, so an ignored card is read but never uploaded.
 *
 * Isracard and Amex also lose any card index whose `cardNumberList` entry has no card number,
 * whatever is ignored: the upload can't name such a card, and refuses the whole month for it.
 */
export function dropIgnored(
  type: SourceType,
  payload: ValidatedPayload,
  ignored: ReadonlySet<string>,
): ValidatedPayload {
  if (type === 'isracard' || type === 'amex') {
    return dropIgnoredIsracardAmex(payload as IsracardCardsTransactionsList, ignored);
  }
  if (ignored.size === 0) return payload;
  switch (type) {
    case 'cal':
      return (payload as CalPayload).filter(e => !ignored.has(e.card));
    case 'max':
      return (payload as MaxPayload).filter(e => !ignored.has(e.accountNumber));
    case 'discount':
      return (payload as DiscountPayload).filter(e => !ignored.has(e.accountNumber));
    default:
      // The other sources drop ignored accounts before reading them.
      return payload;
  }
}
