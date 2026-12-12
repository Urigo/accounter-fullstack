import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import cardLinks from '../actions/2026-12-15T12-00-00.charges-missing-info-card-links.js';
import { MIGRATIONS } from '../run-pg-migrations.js';

/** The migration `2026-12-15T12-00-00.charges-missing-info-card-links` copies its body from. */
const REBUILT_FROM = '2026-12-14T12-00-00.admin-context-on-businesses-admin.sql';

const ACTIONS_DIR = new URL('../actions/', import.meta.url);

/** The names of the migrations that define the function, read from their sources. */
const definingNames = new Set(
  readdirSync(ACTIONS_DIR)
    .filter(file => file.endsWith('.ts'))
    .map(file => readFileSync(new URL(file, ACTIONS_DIR), 'utf8'))
    .filter(source =>
      /create\s+or\s+replace\s+function\s+accounter_schema\.charges_missing_info\s*\(/i.test(
        source,
      ),
    )
    // the migration's own name, not the first `name:` in the file (a column list has those too)
    .map(source => /name:\s*'(\d{4}-\d{2}-\d{2}T[^']+\.sql)'/.exec(source)?.[1]),
);

/**
 * The card-links migration replaces the whole `charges_missing_info` function with a copy of the
 * definition it was rebuilt from plus the card link rules. A newer replacement of the function
 * that runs before it would be silently undone, so this fails until the copy is rebuilt from it.
 */
describe('charges-missing-info-card-links', () => {
  it('is rebuilt from the newest earlier definition of charges_missing_info', () => {
    const definitions = MIGRATIONS.filter(migration => definingNames.has(migration.name)).map(
      migration => migration.name,
    );
    const index = definitions.indexOf(cardLinks.name);

    expect(index).toBeGreaterThan(0);
    expect(definitions[index - 1]).toBe(REBUILT_FROM);
  });
});
