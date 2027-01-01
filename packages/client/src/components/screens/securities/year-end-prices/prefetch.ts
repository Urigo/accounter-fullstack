import type { TimelessDateString } from '../../../../helpers/dates.js';
import chargeQuery from '../../../../relay/__generated__/YearEndPricesChargeQuery.graphql.js';
import pricesQuery from '../../../../relay/__generated__/YearEndPricesQuery.graphql.js';
import { prefetchSectionQuery } from '../../../../relay/section-query.js';
import { resolveYearEndPricesYear } from './helpers.js';

/** Sends the screen's queries for the year of its address, with the variables it will ask for. */
export function prefetchYearEndPrices(yearParam: string | null): void {
  const year = resolveYearEndPricesYear(yearParam);
  prefetchSectionQuery(pricesQuery, { year });
  prefetchSectionQuery(chargeQuery, { yearEnd: `${year}-12-31` as TimelessDateString });
}
