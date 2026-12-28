import { sql, type DatabasePool, type DatabaseTransactionConnection } from 'slonik';
import z from 'zod';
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
 *
 * CHANGING A RATE CHANGES THE PAST. Depreciation is computed from the category's current rate, for
 * every year, so a new rate on a row that assets are recorded under changes the depreciation of
 * years already reported, for every business with such an asset. The function therefore refuses:
 * it throws, and changes nothing, when the list has another rate than the database for a row that
 * depreciation records reference. The migration that makes the correction has to name each such
 * key in `allowRateChangeOf`, which is the statement that those reports are meant to change.
 */
export async function upsertOfficialDepreciationCategories(
  connection: DatabaseTransactionConnection | DatabasePool,
  options: {
    /** Keys whose rate may change although depreciation records reference the row */
    allowRateChangeOf?: readonly string[];
  } = {},
): Promise<void> {
  await assertNoUnapprovedRateChange(connection, new Set(options.allowRateChangeOf ?? []));

  const byKey = new Map(OFFICIAL_DEPRECIATION_CATEGORIES.map(row => [row.key, row]));

  for (const { key, name } of EXISTING_ROWS_TO_ADOPT) {
    const official = byKey.get(key);
    if (!official) {
      throw new Error(`No official depreciation category has the key ${key}`);
    }
    await connection.query(sql.unsafe`
      UPDATE accounter_schema.depreciation_categories
      SET key = ${key}, is_system = TRUE
      WHERE key IS NULL
        AND lower(name) = ${name}
        AND percentage = ${official.rate}
        AND NOT EXISTS (
          SELECT 1 FROM accounter_schema.depreciation_categories taken WHERE taken.key = ${key}
        )
        AND (
          SELECT count(*)
          FROM accounter_schema.depreciation_categories candidate
          WHERE candidate.key IS NULL
            AND lower(candidate.name) = ${name}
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

const rateRowSchema = z.object({ key: z.string(), percentage: z.string() });

/**
 * Throws when the list would change the rate of a row that depreciation records reference and the
 * caller did not name its key.
 */
async function assertNoUnapprovedRateChange(
  connection: DatabaseTransactionConnection | DatabasePool,
  allowed: ReadonlySet<string>,
): Promise<void> {
  const current = await connection.any(sql.type(rateRowSchema)`
    SELECT key, percentage::text AS percentage
    FROM accounter_schema.depreciation_categories
    WHERE key IS NOT NULL
  `);
  const rateOf = new Map(OFFICIAL_DEPRECIATION_CATEGORIES.map(row => [row.key, row.rate]));
  const changing = current
    .filter(row => {
      const rate = rateOf.get(row.key);
      return rate !== undefined && Number(row.percentage) !== rate && !allowed.has(row.key);
    })
    .map(row => row.key);
  if (changing.length === 0) {
    return;
  }

  // `depreciation` forces row-level security, and a deploy migrates as the table's owner with no
  // business context: lifted for this one read, as migrations do (see the package README).
  await connection.query(sql.unsafe`
    ALTER TABLE accounter_schema.depreciation NO FORCE ROW LEVEL SECURITY
  `);
  const inUse = await connection.anyFirst(sql.type(z.object({ key: z.string() }))`
    SELECT c.key
    FROM accounter_schema.depreciation_categories c
    WHERE c.key = ANY(${sql.array(changing, 'text')})
      AND EXISTS (SELECT 1 FROM accounter_schema.depreciation d WHERE d.category = c.id)
    ORDER BY c.key
  `);
  await connection.query(sql.unsafe`
    ALTER TABLE accounter_schema.depreciation FORCE ROW LEVEL SECURITY
  `);

  if (inUse.length > 0) {
    throw new Error(
      `Not changing the official depreciation rates: assets are recorded under ${inUse.join(', ')}, ` +
        'and a new rate changes their depreciation in every year, reported years included. ' +
        'Name these keys in allowRateChangeOf to change them on purpose.',
    );
  }
}
