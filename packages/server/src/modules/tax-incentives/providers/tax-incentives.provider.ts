import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import { filterByKeys } from '../../../shared/helpers/batch-results.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import type { TaxIncentiveRegimeRowInput } from '../helpers/tax-incentive-regime-input.helper.js';
import { translateTaxIncentiveWriteError } from '../helpers/tax-incentive-regime-input.helper.js';
import type {
  IDeleteTaxIncentiveRegimeQuery,
  IGetTaxIncentiveRegimesByOwnerIdsQuery,
  IGetTaxIncentiveRegimesByOwnerIdsResult,
  IInsertTaxIncentiveRegimeQuery,
  IUpdateTaxIncentiveRegimeQuery,
} from '../types.js';

const getTaxIncentiveRegimesByOwnerIds = sql<IGetTaxIncentiveRegimesByOwnerIdsQuery>`
  SELECT r.*
  FROM accounter_schema.tax_incentive_regimes r
  WHERE r.owner_id IN $$ownerIds
  ORDER BY r.from_year, r.regime, r.id;`;

const insertTaxIncentiveRegime = sql<IInsertTaxIncentiveRegimeQuery>`
  INSERT INTO accounter_schema.tax_incentive_regimes (
    owner_id,
    regime,
    is_industrial,
    development_area,
    area_a_share,
    from_year,
    to_year,
    election_year,
    form_908_filed_on,
    notice_date,
    tax_ruling_reference,
    approval_status,
    approval_authority,
    approval_date
  )
  VALUES (
    $ownerId!,
    $regime!,
    $isIndustrial,
    $developmentArea,
    $areaAShare,
    $fromYear!,
    $toYear,
    $electionYear,
    $form908FiledOn,
    $noticeDate,
    $taxRulingReference,
    $approvalStatus,
    $approvalAuthority,
    $approvalDate
  )
  RETURNING *;`;

/** Replaces every editable column; the row is matched by id within the owner. */
const updateTaxIncentiveRegime = sql<IUpdateTaxIncentiveRegimeQuery>`
  UPDATE accounter_schema.tax_incentive_regimes
  SET
    regime = $regime,
    is_industrial = $isIndustrial,
    development_area = $developmentArea,
    area_a_share = $areaAShare,
    from_year = $fromYear,
    to_year = $toYear,
    election_year = $electionYear,
    form_908_filed_on = $form908FiledOn,
    notice_date = $noticeDate,
    tax_ruling_reference = $taxRulingReference,
    approval_status = $approvalStatus,
    approval_authority = $approvalAuthority,
    approval_date = $approvalDate
  WHERE id = $id AND owner_id = $ownerId
  RETURNING *;`;

const deleteTaxIncentiveRegime = sql<IDeleteTaxIncentiveRegimeQuery>`
  DELETE FROM accounter_schema.tax_incentive_regimes
  WHERE id = $id AND owner_id = $ownerId
  RETURNING id;`;

@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class TaxIncentivesProvider {
  constructor(private db: TenantAwareDBClient) {}

  private async batchRegimesByOwnerIds(ownerIds: readonly string[]) {
    const rows = await getTaxIncentiveRegimesByOwnerIds.run({ ownerIds }, this.db);
    // rows come ordered by from_year, regime, id: filtering keeps that order per owner
    return filterByKeys(ownerIds, rows, row => row.owner_id);
  }

  /** The owner's regimes, ordered by `from_year`, `regime`. The owner ID must be lowercase. */
  public getRegimesByOwnerIdLoader = new DataLoader((ownerIds: readonly string[]) =>
    this.batchRegimesByOwnerIds(ownerIds),
  );

  public async insertRegime(
    ownerId: string,
    row: TaxIncentiveRegimeRowInput,
  ): Promise<IGetTaxIncentiveRegimesByOwnerIdsResult> {
    try {
      const [inserted] = await insertTaxIncentiveRegime.run(
        { ownerId, ...regimeParams(row) },
        this.db,
      );
      return inserted;
    } catch (error) {
      throw translateTaxIncentiveWriteError(error, ownerId);
    } finally {
      this.clearCache();
    }
  }

  /** Updates a regime of the owner; `null` when the owner has no such regime. */
  public async updateRegime(
    ownerId: string,
    id: string,
    row: TaxIncentiveRegimeRowInput,
  ): Promise<IGetTaxIncentiveRegimesByOwnerIdsResult | null> {
    try {
      const [updated] = await updateTaxIncentiveRegime.run(
        { id, ownerId, ...regimeParams(row) },
        this.db,
      );
      return updated ?? null;
    } catch (error) {
      throw translateTaxIncentiveWriteError(error, ownerId);
    } finally {
      this.clearCache();
    }
  }

  /** Deletes a regime of the owner; `false` when the owner has no such regime. */
  public async deleteRegime(ownerId: string, id: string): Promise<boolean> {
    try {
      const deleted = await deleteTaxIncentiveRegime.run({ id, ownerId }, this.db);
      return deleted.length > 0;
    } catch (error) {
      throw translateTaxIncentiveWriteError(error, ownerId);
    } finally {
      this.clearCache();
    }
  }

  public clearCache() {
    this.getRegimesByOwnerIdLoader.clearAll();
  }
}

function regimeParams(row: TaxIncentiveRegimeRowInput) {
  return {
    regime: row.regime,
    isIndustrial: row.isIndustrial,
    developmentArea: row.developmentArea,
    areaAShare: row.areaAShare,
    fromYear: row.fromYear,
    toYear: row.toYear,
    electionYear: row.electionYear,
    form908FiledOn: row.form908FiledOn,
    noticeDate: row.noticeDate,
    taxRulingReference: row.taxRulingReference,
    approvalStatus: row.approvalStatus,
    approvalAuthority: row.approvalAuthority,
    approvalDate: row.approvalDate,
  };
}
