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

  it('imports only domain files, nothing from providers, DI, GraphQL or the database', () => {
    for (const { name, text } of sources) {
      for (const specifier of specifiersOf(text)) {
        // A relative `.js` path, possibly with `../` steps...
        expect(specifier, `${name} imports ${specifier}`).toMatch(
          /^\.{1,2}\/(\.\.\/)*([a-z0-9-]+\/)*[a-z0-9-]+\.js$/,
        );
        // ...that still lands inside the domain folder.
        const target = new URL(specifier, new URL(name, DOMAIN_DIR));
        expect(
          target.href.startsWith(DOMAIN_DIR.href),
          `${name} imports ${specifier}, which leaves the domain folder`,
        ).toBe(true);
      }
    }
  });

  it('resolves a ../ import inside the folder and rejects one that leaves it', () => {
    const inside = new URL('../part-a.js', new URL('sub/x.ts', DOMAIN_DIR));
    expect(inside.href.startsWith(DOMAIN_DIR.href)).toBe(true);
    const outside = new URL('../../providers/x.js', new URL('x.ts', DOMAIN_DIR));
    expect(outside.href.startsWith(DOMAIN_DIR.href)).toBe(false);
  });

  it('has no side-effect or dynamic imports', () => {
    for (const { name, text } of sources) {
      expect(text, name).not.toMatch(/^\s*import\s+['"]/m);
      expect(text, name).not.toMatch(/\bimport\(/);
      expect(text, name).not.toMatch(/\brequire\(/);
    }
  });
});
