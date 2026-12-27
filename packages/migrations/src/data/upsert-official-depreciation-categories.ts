import { sql, type DatabasePool, type DatabaseTransactionConnection } from 'slonik';
import {
  EXISTING_ROWS_TO_ADOPT,
  OFFICIAL_DEPRECIATION_CATEGORIES,
} from './official-depreciation-rates.js';

/**
 * Brings the official rows of `depreciation_categories` in line with
 * `official-depreciation-rates.ts`. Safe to run any number of times.
 *
 * 1. A row that predates the list and is the same thing as one of its rows (see
 *    `EXISTING_ROWS_TO_ADOPT`) becomes that official row in place. Its id, name and rate stay, so
 *    the assets recorded under it are untouched. Nothing is adopted when the key is already taken
 *    or when more than one row matches.
 * 2. Every official row is inserted, or, when its key is already there, gets the Hebrew name, the
 *    citation, the rate, the asset class and the notes of the list. `name` of an existing row is
 *    left as it is.
 *
 * Rows without a key (the ones users added) are never read or changed beyond step 1.
 */
export async function upsertOfficialDepreciationCategories(
  connection: DatabaseTransactionConnection | DatabasePool,
): Promise<void> {
  const byKey = new Map(OFFICIAL_DEPRECIATION_CATEGORIES.map(row => [row.key, row]));

  for (const { key, nameMatch } of EXISTING_ROWS_TO_ADOPT) {
    const official = byKey.get(key);
    if (!official) {
      throw new Error(`No official depreciation category has the key ${key}`);
    }
    const pattern = 'equals' in nameMatch ? nameMatch.equals : `%${nameMatch.contains}%`;
    await connection.query(sql.unsafe`
      UPDATE accounter_schema.depreciation_categories
      SET key = ${key}, is_system = TRUE
      WHERE key IS NULL
        AND lower(name) LIKE ${pattern}
        AND percentage = ${official.rate}
        AND NOT EXISTS (
          SELECT 1 FROM accounter_schema.depreciation_categories taken WHERE taken.key = ${key}
        )
        AND (
          SELECT count(*)
          FROM accounter_schema.depreciation_categories candidate
          WHERE candidate.key IS NULL
            AND lower(candidate.name) LIKE ${pattern}
            AND candidate.percentage = ${official.rate}
        ) = 1
    `);
  }

  await connection.query(sql.unsafe`
    INSERT INTO accounter_schema.depreciation_categories
      (key, name, name_he, legal_reference, percentage, asset_class, notes, is_system)
    SELECT
      r.key,
      r.name,
      r."nameHe",
      r."legalReference",
      r.rate,
      r."assetClass"::accounter_schema.depreciation_asset_class,
      r.notes,
      TRUE
    FROM jsonb_to_recordset(${sql.jsonb(JSON.parse(JSON.stringify(OFFICIAL_DEPRECIATION_CATEGORIES)))})
      AS r (
        key text,
        name text,
        "nameHe" text,
        "legalReference" text,
        rate numeric,
        "assetClass" text,
        notes text
      )
    ON CONFLICT (key) DO UPDATE SET
      name_he = EXCLUDED.name_he,
      legal_reference = EXCLUDED.legal_reference,
      percentage = EXCLUDED.percentage,
      asset_class = EXCLUDED.asset_class,
      notes = EXCLUDED.notes,
      is_system = TRUE
  `);
}
