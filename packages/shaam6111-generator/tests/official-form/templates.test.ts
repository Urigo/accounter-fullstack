import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  OFFICIAL_6111_TEMPLATES_DIRECTORY,
  official6111Template,
  official6111Years,
} from '../../src/official-form/index.js';

const read = (name: string) => readFile(join(OFFICIAL_6111_TEMPLATES_DIRECTORY, name));

describe('the blank official forms', () => {
  it.each(official6111Years())('the PDF of %i is the one that was measured', async year => {
    const { sha256, sourceUrl } = official6111Template(year)!;
    const pdf = await read(`6111-${year}.pdf`);
    expect(createHash('sha256').update(pdf).digest('hex')).toBe(sha256);
    expect((await read('README.md')).toString()).toContain(sourceUrl);
  });

  it('there is a PDF for each year with a form, and no other', async () => {
    const files = await readdir(OFFICIAL_6111_TEMPLATES_DIRECTORY);
    expect(files.filter(name => name.endsWith('.pdf')).sort()).toEqual(
      official6111Years().map(year => `6111-${year}.pdf`),
    );
  });
});
