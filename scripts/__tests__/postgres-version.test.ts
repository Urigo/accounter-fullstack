import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The PostgreSQL major version production runs (Azure Database for PostgreSQL, Flexible Server).
 * Code and migrations may rely on what this version offers.
 *
 * Every Postgres image the repo runs must be on this major too: local development, CI and the
 * production-copy script (whose `pg_dump` must be at least the server's version). When production
 * moves to a new major version, change this constant and every image with it; this test fails
 * while they disagree. See "PostgreSQL version" in the README.
 */
const PRODUCTION_POSTGRES_MAJOR = 18;

const repoRoot = join(import.meta.dirname, '../..');

/** The files that name a Postgres image, relative to the repo root. */
function filesNamingAnImage(): string[] {
  const workflows = readdirSync(join(repoRoot, '.github/workflows'))
    .filter(name => /\.ya?ml$/.test(name))
    .map(name => `.github/workflows/${name}`);
  return [
    'docker/docker-compose.dev.yml',
    'docker/Dockerfile',
    'docker/smoke-test.sh',
    'scripts/fetch-prod-db.sh',
    ...workflows,
  ];
}

/** Every `postgres:<major>` image reference in a file, with its line. */
function postgresImages(path: string): { line: number; image: string; major: number }[] {
  return readFileSync(join(repoRoot, path), 'utf8')
    .split('\n')
    .flatMap((text, index) =>
      [...text.matchAll(/\bpostgres:(\d+)[\w.@:-]*/g)].map(match => ({
        line: index + 1,
        image: match[0],
        major: Number(match[1]),
      })),
    );
}

describe('PostgreSQL version', () => {
  it('runs the same major version as production everywhere', () => {
    const otherMajor = filesNamingAnImage().flatMap(path =>
      postgresImages(path)
        .filter(found => found.major !== PRODUCTION_POSTGRES_MAJOR)
        .map(found => `${path}:${found.line} ${found.image}`),
    );
    expect(otherMajor).toEqual([]);
  });

  it('finds the images it checks', () => {
    // A rename that hid these from the check above would otherwise let it pass on nothing.
    expect(postgresImages('docker/docker-compose.dev.yml').length).toBeGreaterThan(0);
    expect(postgresImages('.github/workflows/server-tests.yml').length).toBeGreaterThan(0);
    expect(postgresImages('scripts/fetch-prod-db.sh').length).toBeGreaterThan(0);
  });
});
