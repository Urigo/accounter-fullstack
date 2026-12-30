import type { YearEndFinancialChargeKind } from '../../__generated__/types.js';
import type { TimelessDateString } from '../../shared/types/index.js';
import type { AdminContext } from '../admin-context/types.js';
import type {
  IGetChargesByFiltersResult as IGetChargesByFiltersResultRaw,
  IGetChargesByIdsResult,
} from './__generated__/charges.types.js';
import type {
  MissingRecurringChargeKind,
  RecurringCadence,
} from './helpers/recurring-charges.helper.js';
import { ChargeRequiredWrapper } from './providers/charges.provider.js';

export type * from './__generated__/types.js';

export type IGetChargesByFiltersResult = ChargeRequiredWrapper<IGetChargesByFiltersResultRaw>;

export type { YearEndFinancialChargeSlotProto } from './helpers/year-end-charge-slot.helper.js';
export type { SecuritiesFairValueChargeStatusProto } from './helpers/securities-fair-value-charge-status.helper.js';

/** GraphQL `MissingRecurringCharge` parent: one expected period of a recurring counterparty */
export type MissingRecurringChargeProto = {
  id: string;
  /** The business whose books the charges are in */
  ownerId: string;
  counterpartyId: string;
  cadence: RecurringCadence;
  kind: MissingRecurringChargeKind;
  expectedDate: TimelessDateString;
  usualAmount: number;
  currency: string;
  /** The charge with no document, or the latest payment before a period with no charge */
  lastChargeId: string;
};

/** GraphQL `FinancialChargesGenerationResult` parent: the year's charges, with whose and which year */
export type FinancialChargesGenerationResultProto = {
  id: string;
  /** The business the charges are of, and its admin context */
  ownerId: string;
  adminContext: AdminContext;
  year: number;
  revaluationCharge?: IGetChargesByIdsResult | null;
  taxExpensesCharge?: IGetChargesByIdsResult | null;
  depreciationCharge?: IGetChargesByIdsResult | null;
  recoveryReserveCharge?: IGetChargesByIdsResult | null;
  vacationReserveCharge?: IGetChargesByIdsResult | null;
  bankDepositsRevaluationCharge?: IGetChargesByIdsResult | null;
  securitiesFairValueCharge?: IGetChargesByIdsResult | null;
  securitiesFairValueChargeRequired: boolean;
  /** The date the charges were looked up for, as `findYearEndFinancialCharges` reads it */
  date: TimelessDateString;
  unassignedCharges: {
    id: string;
    kind: YearEndFinancialChargeKind;
    charges: IGetChargesByIdsResult[];
  }[];
};

export type * from './__generated__/charges.types.js';
export type * from './__generated__/charge-spread.types.js';
export type * from './__generated__/charge-discussions.types.js';
export type * from './__generated__/recurring-charges.types.js';
// Both generated files declare it; name one so the two star re-exports don't collide.
export type { NumberOrString } from './__generated__/charges.types.js';
