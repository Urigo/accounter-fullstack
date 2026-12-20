import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadEnvFiles as loadEnvFilesTs } from '../env-files.js';

const require = createRequire(import.meta.url);
const { loadEnvFiles: loadEnvFilesCjs } = require('../../tools/env-files.cjs') as {
  loadEnvFiles: typeof loadEnvFilesTs;
};

const packagesDir = resolve(import.meta.dirname, '../../..');

/** Copies shipped inside builds that cannot import this package. They must stay identical. */
const COPIES = [
  'server/src/shared/helpers/env-files.ts',
  'mcp-server/src/config/env-files.ts',
  'email-ingestion-gateway/src/env-files.ts',
];

describe.each([
  ['env-files.ts', loadEnvFilesTs],
  ['tools/env-files.cjs', loadEnvFilesCjs],
])('%s', (_name, loadEnvFiles) => {
  let dir: string;
  const file = (name: string, text: string): string => {
    const path = join(dir, name);
    writeFileSync(path, text);
    return path;
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'env-files-'));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  // Every expected value below is what dotenv 18 parsed from the same text.
  it('reads values as dotenv did', () => {
    const path = file(
      '.env',
      [
        'PLAIN=from-file',
        'EMPTY=',
        'QUOTED="quoted # not a comment"',
        "SINGLE='single $X'",
        'INLINE=value # inline comment',
        'export EXPORTED=exported',
        'MULTILINE="line1',
        'line2"',
        'ESCAPED="a\\nb"',
        'SPACED =  spaced  ',
        '# a comment',
        'DUP=first',
        'DUP=second',
        'BACKTICK=`backtick`',
        'UNICODE=ünï',
        'a.b-c=dotted',
        'WINDOWS=crlf\r',
      ].join('\n'),
    );
    expect(loadEnvFiles(path, {})).toEqual({
      PLAIN: 'from-file',
      EMPTY: '',
      QUOTED: 'quoted # not a comment',
      SINGLE: 'single $X',
      INLINE: 'value',
      EXPORTED: 'exported',
      MULTILINE: 'line1\nline2',
      ESCAPED: 'a\nb',
      SPACED: 'spaced',
      DUP: 'second',
      BACKTICK: 'backtick',
      UNICODE: 'ünï',
      'a.b-c': 'dotted',
      WINDOWS: 'crlf',
    });
  });

  it('ignores `;` comment lines that contain an `=`, as dotenv did', () => {
    const path = file(
      '.env',
      '; Per-command opt-in: `ALLOW_REMOTE_DB=1 <command>` for one run\nREAL=1\n',
    );
    expect(loadEnvFiles(path, {})).toEqual({ REAL: '1' });
  });

  it('reads the first variable of a file that starts with a byte-order mark', () => {
    expect(loadEnvFiles(file('.env', '\uFEFFFIRST=1\nSECOND=2\n'), {})).toEqual({
      FIRST: '1',
      SECOND: '2',
    });
  });

  it('never overrides a variable that is already set, even to an empty string', () => {
    const target: NodeJS.ProcessEnv = { PRESET: 'from-env', BLANK: '' };
    const parsed = loadEnvFiles(file('.env', 'PRESET=from-file\nBLANK=x\nNEW=new\n'), target);
    expect(target).toEqual({ PRESET: 'from-env', BLANK: '', NEW: 'new' });
    // What the file says is still reported: the opt-in guards read it.
    expect(parsed).toEqual({ PRESET: 'from-file', BLANK: 'x', NEW: 'new' });
  });

  it('lets the earlier file win, and skips files that do not exist', () => {
    const first = file('first.env', 'SHARED=first\nONLY_FIRST=1\n');
    const second = file('second.env', 'SHARED=second\nONLY_SECOND=2\n');
    const target: NodeJS.ProcessEnv = {};
    const parsed = loadEnvFiles([join(dir, 'missing.env'), first, second], target);
    expect(target).toEqual({ SHARED: 'first', ONLY_FIRST: '1', ONLY_SECOND: '2' });
    expect(parsed).toEqual(target);
  });

  it('takes a single path', () => {
    expect(loadEnvFiles(file('.env', 'A=1\n'), {})).toEqual({ A: '1' });
  });

  it('returns nothing and changes nothing when no file exists', () => {
    const target: NodeJS.ProcessEnv = { A: '1' };
    expect(loadEnvFiles([join(dir, 'a.env'), join(dir, 'b.env')], target)).toEqual({});
    expect(target).toEqual({ A: '1' });
  });

  it('throws when a path cannot be read for another reason', () => {
    expect(() => loadEnvFiles(dir, {})).toThrow();
  });
});

describe('copies of env-files.ts', () => {
  const original = readFileSync(resolve(import.meta.dirname, '../env-files.ts'), 'utf8');
  it.each(COPIES)('%s is identical to packages/migrations/src/env-files.ts', copy => {
    expect(readFileSync(join(packagesDir, copy), 'utf8')).toBe(original);
  });
});
