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

/** What a charge's ledger is generated for: to be read, or to be stored. */
export interface LedgerGenerationParams {
  /** Store the generated records when the charge has none stored. */
  insertLedgerRecordsIfNotExists: boolean;
  /**
   * The caller stores the generated records itself (`regenerateLedgerRecords`). Leave it out of a
   * read.
   *
   * Queries generate ledgers too, to compare them with the stored ones, and a query changes
   * nothing. So a generator may write what the ledger is generated from (the payroll of a salary
   * charge, see `attachPayrollToCharge`) only when the ledger is going to be stored.
   */
  storedByCaller?: boolean;
  /**
   * The caller made sure that the inputs a year-end entry needs are there (`assertYearEndInputs`),
   * so they are not computed again. Only a generation that is stored checks them.
   */
  yearEndInputsChecked?: boolean;
}

/**
 * A charge type's ledger generator. It answers the records it generated together with their
 * balance, which `Ledger.balance` reports, or a `CommonError`.
 */
export type LedgerGenerator = ResolverFn<
  Maybe<ResolverTypeWrapper<CommonError | LedgerRecordsProto>>,
  ResolversParentTypes['Charge'],
  GraphQLModules.Context,
  LedgerGenerationParams
>;
