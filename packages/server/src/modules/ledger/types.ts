import type {
  CommonError,
  Maybe,
  ResolverFn,
  ResolversParentTypes,
  ResolverTypeWrapper,
} from '../../__generated__/types.js';
import type { LedgerRecordsProto } from '../../shared/types/index.js';

export type * from './__generated__/types.js';
export type * from './__generated__/ledger.types.js';
export type * from './__generated__/ledger-records-lock.types.js';
export type * from './__generated__/ledger-year-end-balances.types.js';
export type * from './__generated__/unbalanced-businesses.types.js';
export type * from './__generated__/balance-cancellation.types.js';
export type { ExchangeRateGapProto } from './helpers/exchange-rate-gap.helper.js';
export type { SecurityMissingFairValuePrice } from './helpers/securities-fair-value-ledger.helper.js';

/**
 * A charge type's ledger generator. It answers the records it generated together with their
 * balance, which `Ledger.balance` reports, or a `CommonError`.
 */
export type LedgerGenerator = ResolverFn<
  Maybe<ResolverTypeWrapper<CommonError | LedgerRecordsProto>>,
  ResolversParentTypes['Charge'],
  GraphQLModules.Context,
  { insertLedgerRecordsIfNotExists: boolean }
>;
