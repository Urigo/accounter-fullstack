import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " The stored monthly values of a price index for a range of months, both ends included, oldest first. Fails with code BAD_USER_INPUT when a period is not formatted YYYY-MM. "
    priceIndexValues(
      " the index series to read "
      type: PriceIndexType!
      " first month, YYYY-MM "
      fromPeriod: String!
      " last month, YYYY-MM "
      toPeriod: String!
    ): [PriceIndexValue!]! @requiresAuth
    " Link an amount to a price index between two dates: the amount multiplied by the index at the end point over the index at the start point. Nothing is rounded. Fails with code BAD_USER_INPUT when no index is stored for one of the two points. "
    priceIndexLinkage(
      " the index series to link by "
      type: PriceIndexType!
      " the amount to link, in any currency "
      amount: Float!
      " the point the amount is linked from "
      from: PriceIndexPointInput!
      " the point the amount is linked to "
      to: PriceIndexPointInput!
    ): PriceIndexLinkage! @requiresAuth
  }

  extend type Mutation {
    " super-admin only: pull the latest price indexes from CBS (the Israeli Central Bureau of Statistics) into the shared reference tables. Returns one result per index "
    syncPriceIndexes(
      " true re-fetches the whole history; false or omitted fetches only what is new, and skips an index whose next value is not due yet "
      full: Boolean
    ): [PriceIndexSyncResult!]! @requiresAuth
  }

  " CBS price index series "
  enum PriceIndexType {
    " the general consumer price index (CPI) "
    CONSUMER_PRICE_INDEX
  }

  " how a date is resolved to an index month "
  enum PriceIndexMode {
    " the index last published before the date (Income Tax Ordinance s.88 'known index') "
    KNOWN
    " the index for the date's month "
    FOR_PERIOD
  }

  " a point in time to link from or to "
  input PriceIndexPointInput {
    " the day to resolve to an index month (YYYY-MM-DD) "
    date: TimelessDate!
    " how the date picks its index; KNOWN when omitted "
    mode: PriceIndexMode = KNOWN
  }

  " a monthly price index value "
  type PriceIndexValue {
    " YYYY-MM "
    period: String!
    " value as published, in its base "
    value: Float!
    " label of the base the value is published in "
    base: String!
    " value expressed in the latest base of the series "
    valueInLatestBase: Float!
    " label of the latest base of the series "
    latestBase: String!
    " change from the previous month in percent, as published; null when not published "
    monthlyChangePercent: Float
    " change from the same month a year earlier in percent, as published; null when not published "
    yearlyChangePercent: Float
    " the day the value was published. It is the known index for dates after that day "
    publishedOn: TimelessDate!
  }

  " an amount linked between two points of a price index "
  type PriceIndexLinkage {
    " the amount that was passed in "
    amount: Float!
    " the amount multiplied by ratio "
    linkedAmount: Float!
    " linkedAmount minus amount; negative when the index fell "
    linkageDifference: Float!
    " the index at the to point divided by the index at the from point, both on one base "
    ratio: Float!
    " the change of the index between the two points in percent: ratio minus 1, times 100 "
    changePercent: Float!
    " the index value the from point resolved to "
    fromIndex: PriceIndexValue!
    " the index value the to point resolved to "
    toIndex: PriceIndexValue!
  }

  " result of syncing one price index from CBS "
  type PriceIndexSyncResult {
    type: PriceIndexType!
    " number of monthly values added "
    inserted: Int!
    " number of stored monthly values rewritten "
    updated: Int!
    " number of index bases written "
    basesUpserted: Int!
    " true when nothing was fetched or written: the next value is not due yet, or another sync was running "
    skipped: Boolean!
  }
`;
