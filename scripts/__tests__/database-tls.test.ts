import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const repoRoot = join(import.meta.dirname, '../..');

/** Ways to connect over TLS without checking who answered, in `pg`, its URLs and pgTyped's config. */
const UNVERIFIED_TLS = String.raw`rejectUnauthorized["']?[[:space:]]*:[[:space:]]*false|sslmode=no-verify`;

/** Tracked source and config lines that match, without docs, tests and the frozen legacy package. */
function linesMatching(pattern: string): string[] {
  try {
    return execFileSync(
      'git',
      [
        'grep',
        '-nE',
        pattern,
        '--',
        'packages/*.ts',
        'packages/*.js',
        'packages/*.mjs',
        'packages/*.json',
        'scripts',
        'docker',
        ':!*__tests__*',
        ':!packages/old-accounter',
      ],
      { cwd: repoRoot, encoding: 'utf8' },
    )
      .trim()
      .split('\n');
  } catch (error) {
    // `git grep` exits with 1 when nothing matches, and higher when it could not search.
    if ((error as { status?: number }).status === 1) {
      return [];
    }
    throw error;
  }
}

describe('database TLS', () => {
  it('never accepts a server certificate without verifying it', () => {
    // Encryption alone does not stop a machine in the middle: it can present its own certificate
    // and read the password. `ssl: true` verifies, and NODE_EXTRA_CA_CERTS adds a private CA.
    expect(linesMatching(UNVERIFIED_TLS)).toEqual([]);
  });

  it('searches the files that open connections', () => {
    // A wrong path list would otherwise let the check above pass on nothing.
    const found = linesMatching('ssl: env.postgres.ssl').join('\n');
    expect(found).toContain('packages/server/src/index.ts');
    expect(linesMatching('"ssl": true').join('\n')).toContain('packages/server/pgconfig.json');
  });
});
