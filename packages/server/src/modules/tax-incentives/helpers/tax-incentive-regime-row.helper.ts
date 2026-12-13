import type { IGetTaxIncentiveRegimesByOwnerIdsResult, TaxIncentiveRegimeProto } from '../types.js';

/** A stored `tax_incentive_regimes` row → the camelCase regime the module works with. */
export function mapTaxIncentiveRegimeRow(
  row: IGetTaxIncentiveRegimesByOwnerIdsResult,
): TaxIncentiveRegimeProto {
  return {
    id: row.id,
    ownerId: row.owner_id,
    regime: row.regime,
    isIndustrial: row.is_industrial,
    developmentArea: row.development_area,
    // pgtyped reads numeric as a string
    areaAShare: row.area_a_share === null ? null : Number(row.area_a_share),
    fromYear: row.from_year,
    toYear: row.to_year,
    electionYear: row.election_year,
    form908FiledOn: row.form_908_filed_on,
    noticeDate: row.notice_date,
    taxRulingReference: row.tax_ruling_reference,
    approvalStatus: row.approval_status,
    approvalAuthority: row.approval_authority,
    approvalDate: row.approval_date,
  };
}
