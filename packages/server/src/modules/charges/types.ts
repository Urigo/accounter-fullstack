import type { ChargeListRow } from './providers/charges-by-filters.sql.js';
import type { ChargeRow } from './providers/charges.models.js';
import { ChargeRequiredWrapper } from './providers/charges.provider.js';

export type * from './__generated__/types.js';
export type * from './__generated__/charge-spread.types.js';

// The charges provider builds its SQL with Sequelize, not pgtyped. These keep the names (and
// shapes) the pgtyped-generated types had, which the rest of the server imports.
export type {
  accountant_status,
  charge_type,
  currency,
  IBatchUpdateChargesParams,
  IDeleteChargesByIdsParams,
  IGenerateChargeParams,
  IGetSimilarChargesParams,
  IUpdateAccountantApprovalParams,
  IUpdateChargeParams,
  IUpdateChargesDescriptionAndTypeParams,
} from './providers/charges.models.js';
export type { NumberOrString } from './__generated__/charge-spread.types.js';
export type stringArray = string[];

export type accountant_statusArray = import('./providers/charges.models.js').accountant_status[];

/** A row of `accounter_schema.charges`. */
export type IGetChargesByIdsResult = ChargeRow;
export type IGenerateChargeResult = ChargeRow;
export type IUpdateChargeResult = ChargeRow;
export type IBatchUpdateChargesResult = ChargeRow;
export type IUpdateAccountantApprovalResult = ChargeRow;
export type IUpdateChargesDescriptionAndTypeResult = ChargeRow;
export type IGetChargesByMissingRequiredInfoResult = ChargeRow;
export type IGetSimilarChargesResult = ChargeRow;
export type IGetChargesByTransactionIdsResult = ChargeRow & { transaction_id: string };

export type IGetChargesByFiltersResult = ChargeRequiredWrapper<ChargeListRow>;
