import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/*
 * The Hebrew dictionary against the source. English is its own key, so nothing in the type system
 * ties a `t('…')` call to its translation: this test does.
 */

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, '..', '..');
const dictionaryDir = join(here, '..', 'he');

function sourceFiles(dir: string): string[] {
  const found: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      if (['__tests__', '__generated__', 'gql', 'i18n', 'landing'].includes(name)) {
        continue;
      }
      found.push(...sourceFiles(path));
    } else if (/\.tsx?$/.test(name) && !/\.(test|stories)\.tsx?$/.test(name)) {
      found.push(path);
    }
  }
  return found;
}

const LITERAL = String.raw`(?:'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|` + '`((?:[^`\\\\$]|\\\\.)*)`)';
// `t('…')`, `t("…")` and `t(\`…\`)` without interpolation, with escaped quotes inside.
const CALL = new RegExp(String.raw`(?<![\w.$])t\(\s*` + LITERAL, 'g');
// `tc('context', '…')`: the key is `… [context]`.
const CONTEXT_CALL = new RegExp(String.raw`(?<![\w.$])tc\(\s*'([\w-]+)',\s*` + LITERAL, 'g');
// Some screens have a label function of their own called `t`. Only files that take theirs from here count.
const IMPORTS_T = /import \{[^}]*\b(?:t|tc)\b[^}]*\} from '[./]+\/i18n\/index\.js'/;

function unescape(literal: string): string {
  return literal.replace(/\\(u[0-9a-fA-F]{4}|.)/g, (_match, escaped: string) => {
    if (escaped.startsWith('u')) {
      return String.fromCharCode(parseInt(escaped.slice(1), 16));
    }
    return escaped === 'n' ? '\n' : escaped;
  });
}

function usedKeys(): Map<string, string> {
  const keys = new Map<string, string>();
  for (const file of sourceFiles(src)) {
    const text = readFileSync(file, 'utf8');
    if (!IMPORTS_T.test(text)) {
      continue;
    }
    const add = (key: string): void => {
      if (!keys.has(key)) {
        keys.set(key, relative(src, file));
      }
    };
    for (const match of text.matchAll(CALL)) {
      add(unescape(match[1] ?? match[2] ?? match[3]));
    }
    for (const match of text.matchAll(CONTEXT_CALL)) {
      add(`${unescape(match[2] ?? match[3] ?? match[4])} [${match[1]}]`);
    }
  }
  return keys;
}

function dictionaries(): Map<string, Record<string, string>> {
  const files = new Map<string, Record<string, string>>();
  for (const name of readdirSync(dictionaryDir)) {
    if (name.endsWith('.json')) {
      files.set(
        name,
        JSON.parse(readFileSync(join(dictionaryDir, name), 'utf8')) as Record<string, string>,
      );
    }
  }
  return files;
}

function placeholders(text: string): string[] {
  return [...text.matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort();
}

describe('Hebrew dictionary', () => {
  const files = dictionaries();
  const merged = new Map<string, { file: string; hebrew: string }>();
  const conflicts: string[] = [];
  for (const [file, entries] of files) {
    for (const [english, hebrew] of Object.entries(entries)) {
      const earlier = merged.get(english);
      if (earlier && earlier.hebrew !== hebrew) {
        conflicts.push(
          `"${english}": "${earlier.hebrew}" (${earlier.file}) / "${hebrew}" (${file})`,
        );
      }
      merged.set(english, { file, hebrew });
    }
  }

  it('translates every sentence the source passes to t()', () => {
    const missing = [...usedKeys()]
      .filter(([key]) => !merged.has(key))
      .map(([key, file]) => `${file}: ${JSON.stringify(key)}`);
    expect(missing).toEqual([]);
  });

  it('gives one English sentence one Hebrew translation across files', () => {
    expect(conflicts).toEqual([]);
  });

  // Hebrew may drop one ("one change" spells the number out) but never invent one.
  it('uses only the placeholders of the English sentence', () => {
    const broken = [...merged]
      .filter(([english, { hebrew }]) => {
        const allowed = placeholders(english);
        return placeholders(hebrew).some(name => !allowed.includes(name));
      })
      .map(([english, { file }]) => `${file}: ${JSON.stringify(english)}`);
    expect(broken).toEqual([]);
  });

  it('has no empty translation', () => {
    const empty = [...merged]
      .filter(([, { hebrew }]) => hebrew.trim() === '')
      .map(([english, { file }]) => `${file}: ${JSON.stringify(english)}`);
    expect(empty).toEqual([]);
  });
});
