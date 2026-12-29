import type { depreciation_asset_class } from '../types.js';

export type Form6111AssetCodes = {
  /** The line of the group's cost */
  cost: number | null;
  /** The line of the group's accumulated depreciation; null where Form 6111 has none */
  accumulatedDepreciation: number | null;
};

/**
 * The Form 6111 lines each asset class is reported on: fixed assets have a cost line (8010-8090)
 * and an accumulated depreciation line (8110-8190); intangibles (8610-8690) are reported net, so
 * they have no accumulated depreciation line.
 *
 * A suggestion for classifying a business's accounts, such as the accumulated depreciation account
 * of each depreciation category. Nothing is booked or reported by it.
 */
export const FORM_6111_CODES_BY_ASSET_CLASS: Record<depreciation_asset_class, Form6111AssetCodes> =
  {
    BUILDINGS: { cost: 8010, accumulatedDepreciation: 8110 },
    LEASEHOLD_IMPROVEMENTS: { cost: 8020, accumulatedDepreciation: 8120 },
    MACHINERY_AND_EQUIPMENT: { cost: 8030, accumulatedDepreciation: 8130 },
    VEHICLES: { cost: 8040, accumulatedDepreciation: 8140 },
    COMPUTERS: { cost: 8050, accumulatedDepreciation: 8150 },
    FURNITURE: { cost: 8060, accumulatedDepreciation: 8160 },
    OTHER_FIXED: { cost: 8090, accumulatedDepreciation: 8190 },
    GOODWILL: { cost: 8610, accumulatedDepreciation: null },
    PATENTS_AND_COPYRIGHTS: { cost: 8630, accumulatedDepreciation: null },
    OTHER_INTANGIBLE: { cost: 8690, accumulatedDepreciation: null },
  };

const NO_CODES: Form6111AssetCodes = { cost: null, accumulatedDepreciation: null };

export function form6111CodesOfAssetClass(
  assetClass: depreciation_asset_class | null | undefined,
): Form6111AssetCodes {
  return assetClass ? FORM_6111_CODES_BY_ASSET_CLASS[assetClass] : NO_CODES;
}
