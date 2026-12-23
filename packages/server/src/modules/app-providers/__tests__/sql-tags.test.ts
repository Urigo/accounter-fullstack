import { globSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseTSQuery } from '@pgtyped/parser';
import { describe, expect, it } from 'vitest';

/**
 * pgtyped's parser for `sql` tags knows nothing of SQL comments or strings. Some queries it accepts
 * without an error are then sent changed, and neither codegen nor the runtime says so:
 *
 * - an apostrophe in a comment starts a string that runs to the next apostrophe, and a `;` in a
 *   comment ends the query: everything after it is dropped from the text that is sent;
 * - a `$name` in a comment is read as a parameter;
 * - `$name != x` is read as `$name!` (a required parameter) followed by `= x`, so the condition
 *   flips;
 * - the runtime reads only the template's first string, so a `${…}` in a tag is lost.
 *
 * This parses every `sql` tag of the server, as the runtime does at import, and fails on a parse
 * error and on each of these. It needs no database.
 */

const SRC = fileURLToPath(new URL('../../../', import.meta.url));

const TAG = /\bsql(?:<[^>]*>)?`([\s\S]*?)`/g;

function sqlTags(): { file: string; name: string; text: string }[] {
  const found: { file: string; name: string; text: string }[] = [];
  for (const file of globSync('**/*.ts', { cwd: SRC })) {
    if (file.includes('__tests__') || file.includes('__generated__') || file.endsWith('.d.ts')) {
      continue;
    }
    const source = readFileSync(SRC + file, 'utf8');
    for (const match of source.matchAll(TAG)) {
      const name = /(\w+)\s*=\s*$/.exec(source.slice(0, match.index))?.[1] ?? '?';
      found.push({ file, name, text: match[1] });
    }
  }
  return found;
}

/** The comments of a statement, found the way Postgres finds them: not inside strings or names. */
function comments(text: string): string[] {
  const found: string[] = [];
  let i = 0;
  while (i < text.length) {
    const rest = text.slice(i, i + 2);
    if (rest === '--') {
      const end = text.indexOf('\n', i);
      const stop = end === -1 ? text.length : end;
      found.push(text.slice(i, stop));
      i = stop;
    } else if (rest === '/*') {
      const end = text.indexOf('*/', i + 2);
      const stop = end === -1 ? text.length : end + 2;
      found.push(text.slice(i, stop));
      i = stop;
    } else if (text[i] === "'" || text[i] === '"') {
      const quote = text[i];
      let j = i + 1;
      while (j < text.length && !(text[j] === quote && text[j + 1] !== quote)) {
        j += text[j] === quote ? 2 : 1;
      }
      i = j + 1;
    } else {
      i++;
    }
  }
  return found;
}

function withoutComments(text: string): string {
  let code = text;
  for (const comment of comments(text)) {
    code = code.replace(comment, ' ');
  }
  return code;
}

describe('sql tags', () => {
  const all = sqlTags();
  const describeTag = ({ file, name }: { file: string; name: string }) => `${file}: ${name}`;

  it('finds the queries of the server', () => {
    // A guard on the reader itself: if the pattern stopped matching, every check below would pass.
    expect(all.length).toBeGreaterThan(500);
  });

  // pgtyped's ANTLR parser takes about a second for all the queries, and several on a busy machine.
  it('parses without errors', { timeout: 30_000 }, () => {
    const failing = all
      .map(tag => ({ tag, events: parseTSQuery(tag.text, tag.name).events }))
      .filter(({ events }) => events.length > 0)
      .map(({ tag, events }) => `${describeTag(tag)}: ${events[0]!.message.text}`);
    expect(failing).toEqual([]);
  });

  it('keeps apostrophes, semicolons and $names out of comments', () => {
    const failing = all.flatMap(tag =>
      comments(tag.text)
        .filter(comment => /[';]|\$\w/.test(comment))
        .map(comment => `${describeTag(tag)}: ${comment.trim().slice(0, 80)}`),
    );
    expect(failing, 'Reword the comment, or move it into TypeScript above the query').toEqual([]);
  });

  it('puts a space between a parameter and != or !~', () => {
    // pgtyped reads `$a != 1` as `$a!` followed by `= 1`. Write the condition as `$a <> 1`, or
    // with the parameter on the right: `1 != $a`.
    const failing = all
      .filter(tag => /\$\$?\w+\s*![=~]/.test(withoutComments(tag.text)))
      .map(describeTag);
    expect(failing).toEqual([]);
  });

  it('has no ${…} interpolations', () => {
    // The runtime builds the query from the template's first string only.
    const failing = all.filter(tag => tag.text.includes('${')).map(describeTag);
    expect(failing).toEqual([]);
  });
});
