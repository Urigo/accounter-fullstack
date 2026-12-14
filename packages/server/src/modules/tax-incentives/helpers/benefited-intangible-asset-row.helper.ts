import type {
  BenefitedIntangibleAssetProto,
  IGetBenefitedIntangibleAssetsByOwnerIdsResult,
} from '../types.js';

/** A stored `benefited_intangible_assets` row → the camelCase asset the module works with. */
export function mapBenefitedIntangibleAssetRow(
  row: IGetBenefitedIntangibleAssetsByOwnerIdsResult,
): BenefitedIntangibleAssetProto {
  return {
    id: row.id,
    ownerId: row.owner_id,
    kind: row.kind,
    description: row.description,
    developmentStartDate: row.development_start_date,
    fromYear: row.from_year,
    toYear: row.to_year,
    productGroup: row.product_group,
    // pgtyped reads numeric as a string
    openingQualifyingRd: Number(row.opening_qualifying_rd),
    openingTotalRd: Number(row.opening_total_rd),
    openingAsOfYear: row.opening_as_of_year,
  };
}
