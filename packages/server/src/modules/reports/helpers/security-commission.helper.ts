import type { Injector } from 'graphql-modules';
import type { Currency } from '../../../shared/enums.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { ExchangeRateNotAvailableError } from '../../exchange-rates/helpers/exchange.helper.js';
import { ExchangeProvider } from '../../exchange-rates/providers/exchange.provider.js';
import type { SecurityExecutionRow } from '../../foreign-securities/types.js';
import { getExpectedCommissionCharge } from '../../ledger/helpers/foreign-securities-ledger.helper.js';

/**
 * The trading commission the bank charged on an execution, in the local currency at the rate of
 * `date` (its trade date unless given): 0 when it reports none, and null when it reports one whose
 * value cannot be worked out, for lack of a value in its currency or of a rate.
 */
export async function getCommissionLocal(
  injector: Injector,
  execution: SecurityExecutionRow,
  localCurrency: Currency,
  date: TimelessDateString = execution.trade_date,
): Promise<number | null> {
  const charge = getExpectedCommissionCharge(execution);
  if (!charge) {
    // no commission, unless the bank reports one in a currency it gives no value for
    const isReported = [
      execution.trade_commission_value_nis,
      execution.trade_commission_value_trade_currency,
    ].some(value => (Number(value) || 0) !== 0);
    return isReported ? null : 0;
  }
  // the charge is signed as the cash moves: money out is negative
  const commission = -charge.amount;
  if (charge.currency === localCurrency) {
    return commission;
  }
  try {
    const rate = await injector
      .get(ExchangeProvider)
      .getExchangeRates(charge.currency, localCurrency, date);
    return commission * rate;
  } catch (error) {
    if (error instanceof ExchangeRateNotAvailableError) {
      return null;
    }
    throw error;
  }
}
