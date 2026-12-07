import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const DOMAIN_DIR = new URL('../', import.meta.url);

/** The non-test sources of the domain folder, in every subfolder. */
const sources = readdirSync(DOMAIN_DIR, { recursive: true, encoding: 'utf8' })
  .map(name => name.replaceAll('\\', '/'))
  .filter(name => name.endsWith('.ts') && !name.split('/').includes('__tests__'))
  .map(name => ({ name, text: readFileSync(new URL(name, DOMAIN_DIR), 'utf8') }));

/** Every module specifier an `import` or `export … from` of the file names. */
function specifiersOf(text: string): string[] {
  return [...text.matchAll(/(?:import|export)\s[^;]*?from\s+['"]([^'"]+)['"]/gs)].map(
    match => match[1]!,
  );
}

describe('report-973/domain purity', () => {
  it('finds the sources', () => {
    expect(sources.map(source => source.name)).toContain('part-f.ts');
  });

  it('imports only sibling domain files, nothing from providers, DI, GraphQL or the database', () => {
    for (const { name, text } of sources) {
      for (const specifier of specifiersOf(text)) {
        expect(specifier, `${name} imports ${specifier}`).toMatch(/^\.\/([a-z0-9-]+\/)*[a-z0-9-]+\.js$/);
      }
    }
  });

  it('has no side-effect or dynamic imports', () => {
    for (const { name, text } of sources) {
      expect(text, name).not.toMatch(/^\s*import\s+['"]/m);
      expect(text, name).not.toMatch(/\bimport\(/);
      expect(text, name).not.toMatch(/\brequire\(/);
    }
  });
});
