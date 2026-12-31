import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import {
  mergePartDProfiles,
  translateReport973ProfileWriteError,
  type Report973ProfilePatch,
} from '../helpers/report-973-profile.helper.js';
import type {
  IGetLatestReport973PartEBaselineQuery,
  IGetReport973PartDProfilesUpToYearQuery,
  IGetReport973ProfilesByOwnerAndYearsQuery,
  IGetReport973ProfilesByOwnerAndYearsResult,
  IUpsertReport973ProfileQuery,
  Report973EffectivePartDProfile,
  Report973EffectivePartEBaseline,
  Report973PartEBaselineData,
} from '../types.js';

const getReport973ProfilesByOwnerAndYears = sql<IGetReport973ProfilesByOwnerAndYearsQuery>`
  SELECT p.*
  FROM accounter_schema.report_973_profiles p
  WHERE (p.owner_id, p.year) IN (
    SELECT k.owner_id, k.year
    FROM unnest($ownerIds::uuid[], $years::smallint[]) AS k(owner_id, year)
  );`;

const getLatestReport973PartEBaseline = sql<IGetLatestReport973PartEBaselineQuery>`
  SELECT p.year, p.part_e_baseline
  FROM accounter_schema.report_973_profiles p
  WHERE p.owner_id = $ownerId
    AND p.year <= $year
    AND p.part_e_baseline <> '{}'::jsonb
  ORDER BY p.year DESC
  LIMIT 1;`;

const getReport973PartDProfilesUpToYear = sql<IGetReport973PartDProfilesUpToYearQuery>`
  SELECT p.year, p.part_d_inputs, p.rnd_classification_overrides
  FROM accounter_schema.report_973_profiles p
  WHERE p.owner_id = $ownerId
    AND p.year <= $year
    AND (p.part_d_inputs <> '{}'::jsonb OR p.rnd_classification_overrides <> '[]'::jsonb)
  ORDER BY p.year;`;

/**
 * Creates or updates one profile row. A NULL parameter keeps the stored block (or the column
 * default `{}` / `[]` on insert); the caller passes `'{}'` / `'[]'` to clear a block.
 */
const upsertReport973Profile = sql<IUpsertReport973ProfileQuery>`
  INSERT INTO accounter_schema.report_973_profiles (
    owner_id,
    year,
    group_figures,
    part_e_baseline,
    competitive_enterprise,
    regulation_10,
    declaration,
    part_f_inputs,
    cell_overrides,
    part_d_inputs,
    rnd_classification_overrides
  )
  VALUES (
    $ownerId!,
    $year!,
    COALESCE($groupFigures::jsonb, '{}'::jsonb),
    COALESCE($partEBaseline::jsonb, '{}'::jsonb),
    COALESCE($competitiveEnterprise::jsonb, '{}'::jsonb),
    COALESCE($regulation10::jsonb, '{}'::jsonb),
    COALESCE($declaration::jsonb, '{}'::jsonb),
    COALESCE($partFInputs::jsonb, '{}'::jsonb),
    COALESCE($cellOverrides::jsonb, '[]'::jsonb),
    COALESCE($partDInputs::jsonb, '{}'::jsonb),
    COALESCE($rndClassificationOverrides::jsonb, '[]'::jsonb)
  )
  ON CONFLICT (owner_id, year) DO UPDATE SET
    group_figures = COALESCE($groupFigures::jsonb, report_973_profiles.group_figures),
    part_e_baseline = COALESCE($partEBaseline::jsonb, report_973_profiles.part_e_baseline),
    competitive_enterprise = COALESCE($competitiveEnterprise::jsonb, report_973_profiles.competitive_enterprise),
    regulation_10 = COALESCE($regulation10::jsonb, report_973_profiles.regulation_10),
    declaration = COALESCE($declaration::jsonb, report_973_profiles.declaration),
    part_f_inputs = COALESCE($partFInputs::jsonb, report_973_profiles.part_f_inputs),
    cell_overrides = COALESCE($cellOverrides::jsonb, report_973_profiles.cell_overrides),
    part_d_inputs = COALESCE($partDInputs::jsonb, report_973_profiles.part_d_inputs),
    rnd_classification_overrides = COALESCE($rndClassificationOverrides::jsonb, report_973_profiles.rnd_classification_overrides)
  RETURNING *;`;

type OwnerYearKey = { ownerId: string; year: number };

/** Serializes a block for its JSONB parameter; `undefined` (keep the stored block) is NULL. */
function toJsonParam(value: unknown): string | null {
  return value === undefined ? null : JSON.stringify(value);
}

@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class Report973ProfileProvider {
  constructor(private db: TenantAwareDBClient) {}

  private async batchProfilesByOwnerAndYears(keys: readonly OwnerYearKey[]) {
    const rows = await getReport973ProfilesByOwnerAndYears.run(
      {
        ownerIds: keys.map(key => key.ownerId),
        years: keys.map(key => key.year),
      },
      this.db,
    );
    return keys.map(
      ({ ownerId, year }) =>
        rows.find(row => row.owner_id === ownerId && row.year === year) ?? null,
    );
  }

  /** The owner's profile row of a tax year, or `null` when none is stored. */
  public getProfileByOwnerAndYearLoader = new DataLoader(
    (keys: readonly OwnerYearKey[]) => this.batchProfilesByOwnerAndYears(keys),
    { cacheKeyFn: ({ ownerId, year }) => `${ownerId}:${year}` },
  );

  /**
   * The Part E baseline in force for a tax year: the non-empty `part_e_baseline` of the latest
   * profile with `year <= year`, with the year it came from; `null` when no profile up to the year
   * has one. The baseline is a fixed fact (the two-year average before the first benefit year)
   * that is stored per year, so a year without its own baseline inherits the latest earlier one,
   * and saving a baseline on a later year supersedes it from then on. Not cached: it reads
   * across years, and a write to any year can change the answer.
   */
  public async getLatestPartEBaseline(
    ownerId: string,
    year: number,
  ): Promise<Report973EffectivePartEBaseline | null> {
    const [row] = await getLatestReport973PartEBaseline.run({ ownerId, year }, this.db);
    if (!row) {
      return null;
    }
    return { sourceYear: row.year, values: row.part_e_baseline as Report973PartEBaselineData };
  }

  /**
   * The Part D profile in force for a tax year (see `mergePartDProfiles`): the Part D inputs of the
   * latest profile up to the year that has them, and the classification overrides of all the
   * profiles up to the year, the latest year winning per charge and tax category. Cumulative
   * because the R&D of earlier years counts in every later year's Part D. Not cached: it reads
   * across years, and a write to any year can change the answer.
   */
  public async getPartDProfile(
    ownerId: string,
    year: number,
  ): Promise<Report973EffectivePartDProfile> {
    const rows = await getReport973PartDProfilesUpToYear.run({ ownerId, year }, this.db);
    return mergePartDProfiles(
      rows.map(row => ({
        year: row.year,
        partDInputs: row.part_d_inputs,
        rndClassificationOverrides: row.rnd_classification_overrides,
      })),
      year,
    );
  }

  /**
   * Creates or updates the owner's profile of a tax year. Each block of `patch` that is
   * `undefined` is kept as stored; any other value replaces the stored block (`{}` / `[]` clear
   * it). The patch must already be validated and normalized (`normalizeReport973ProfileInput`).
   */
  public async upsertProfile(
    ownerId: string,
    year: number,
    patch: Report973ProfilePatch,
  ): Promise<IGetReport973ProfilesByOwnerAndYearsResult> {
    try {
      const [row] = await upsertReport973Profile.run(
        {
          ownerId,
          year,
          groupFigures: toJsonParam(patch.groupFigures),
          partEBaseline: toJsonParam(patch.partEBaseline),
          competitiveEnterprise: toJsonParam(patch.competitiveEnterprise),
          regulation10: toJsonParam(patch.regulation10),
          declaration: toJsonParam(patch.declaration),
          partFInputs: toJsonParam(patch.partFInputs),
          cellOverrides: toJsonParam(patch.cellOverrides),
          partDInputs: toJsonParam(patch.partDInputs),
          rndClassificationOverrides: toJsonParam(patch.rndClassificationOverrides),
        },
        this.db,
      );
      return row;
    } catch (error) {
      throw translateReport973ProfileWriteError(error, ownerId, year);
    } finally {
      this.clearCache();
    }
  }

  public clearCache() {
    this.getProfileByOwnerAndYearLoader.clearAll();
  }
}
