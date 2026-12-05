import type { IGetChargesByFiltersResult as IGetChargesByFiltersResultRaw } from './charges-provider.types.js';
import { ChargeRequiredWrapper } from './providers/charges.provider.js';

export type * from './__generated__/types.js';

export type IGetChargesByFiltersResult = ChargeRequiredWrapper<IGetChargesByFiltersResultRaw>;

export type * from './charges-provider.types.js';
export type * from './__generated__/charge-spread.types.js';
// Both modules declare it; name one so the two star re-exports don't collide.
export type { NumberOrString } from './charges-provider.types.js';
