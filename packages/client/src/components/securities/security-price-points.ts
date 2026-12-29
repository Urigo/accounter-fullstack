export interface MarketPrice {
  date: string;
  securityKey: string;
  unitPrice?: { raw: number; currency: string } | null;
}

export interface EnteredPrice {
  date: string;
  price: { raw: number; currency: string };
}

export interface Trade {
  tradeDate: string;
  tradeType: string;
  quantity?: number | null;
  tradeGrossValue?: { raw: number; currency: string } | null;
}

/** A day of the price chart: its market price, and what was bought and sold on it. */
export interface PricePoint {
  /** Midnight UTC of the day, for a time axis */
  time: number;
  date: string;
  price?: number;
  /** Average price per unit of the day's buys, and their units */
  bought?: number;
  boughtUnits?: number;
  sold?: number;
  soldUnits?: number;
}

export interface PriceHistory {
  currency: string;
  /** Oldest first */
  points: PricePoint[];
  hasPrices: boolean;
}

const TRADE_SIDES: Record<string, 'bought' | 'sold'> = {
  BUY: 'bought',
  SELL: 'sold',
  REDEMPTION: 'sold',
};

/** The prices of one of the security's Poalim keys: a listing abroad is not priced as one here. */
function pricesOfNewestKey(prices: readonly MarketPrice[]) {
  const priced = prices.flatMap(({ date, securityKey, unitPrice }) =>
    unitPrice ? [{ date, securityKey, ...unitPrice }] : [],
  );
  const newest = priced.reduce<(typeof priced)[number] | null>(
    (latest, price) => (!latest || price.date > latest.date ? price : latest),
    null,
  );
  return priced.filter(
    price => price.securityKey === newest?.securityKey && price.currency === newest.currency,
  );
}

/**
 * The security's price over time with its trades on it, all in one currency: the market prices the
 * bank gave, or without any the year-end prices entered by hand.
 *
 * A trade's price is its gross value per unit, not the bank's quoted price, whose unit is not known.
 * Null when there is nothing to draw a line or a mark from.
 */
export function priceHistory({
  marketPrices,
  enteredPrices,
  trades,
}: {
  marketPrices: readonly MarketPrice[];
  enteredPrices: readonly EnteredPrice[];
  trades: readonly Trade[];
}): PriceHistory | null {
  const market = pricesOfNewestKey(marketPrices);
  const entered = enteredPrices.map(({ date, price }) => ({ date, ...price }));
  const prices = market.length ? market : entered;
  const currency =
    prices.at(-1)?.currency ??
    trades.find(trade => trade.tradeGrossValue)?.tradeGrossValue?.currency;
  if (!currency) {
    return null;
  }

  const points = new Map<string, PricePoint>();
  const pointOf = (date: string): PricePoint => {
    const point = points.get(date) ?? { date, time: Date.parse(date) };
    points.set(date, point);
    return point;
  };
  for (const price of prices) {
    if (price.currency === currency) {
      pointOf(price.date).price = price.raw;
    }
  }
  for (const { tradeDate, tradeType, quantity, tradeGrossValue } of trades) {
    const side = TRADE_SIDES[tradeType];
    if (!side || !quantity || quantity < 0 || tradeGrossValue?.currency !== currency) {
      continue;
    }
    const point = pointOf(tradeDate);
    const unitsKey = `${side}Units` as const;
    const units = point[unitsKey] ?? 0;
    const value = (point[side] ?? 0) * units + Math.abs(tradeGrossValue.raw);
    point[unitsKey] = units + quantity;
    point[side] = value / (units + quantity);
  }
  if (points.size < 2) {
    return null;
  }
  return {
    currency,
    points: [...points.values()].sort((a, b) => a.time - b.time),
    hasPrices: prices.length > 0,
  };
}
