import { createHash } from 'node:crypto';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadTemplate, TemplateUnavailableError } from '../src/templates.js';

const bytes = new TextEncoder().encode('a blank form');
const template = {
  form: '999',
  year: 2025,
  sourceUrl: 'https://example.com/999.pdf',
  sha256: createHash('sha256').update(bytes).digest('hex'),
};

describe('loadTemplate', () => {
  it('reads the form of the year', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'templates-'));
    await writeFile(join(directory, '999-2025.pdf'), bytes);
    expect(new Uint8Array(await loadTemplate(template, directory))).toEqual(bytes);
  });

  it('refuses a form that is not there, or is another file', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'templates-'));
    const load = () => loadTemplate(template, directory).catch((error: unknown) => error);
    expect(await load()).toBeInstanceOf(TemplateUnavailableError);
    expect(await load()).toMatchObject({ reason: 'missing' });
    await writeFile(join(directory, '999-2025.pdf'), 'another edition');
    expect(await load()).toMatchObject({ reason: 'changed' });
  });
});
