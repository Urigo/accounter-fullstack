import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  importDocumentsDirectly,
  importFragmentMaskingDirectly,
  readDocuments,
} from '../../split-graphql-documents.js';

const generated = readFileSync(path.join(import.meta.dirname, '../gql/graphql.ts'), 'utf8');

describe('readDocuments', () => {
  it('finds every document the codegen client preset generates', () => {
    // A document the plugin misses stays in the entry chunk, so the two counts must agree.
    const exported = generated.match(/^export const \w+(?:Document|FragmentDoc) = /gm) ?? [];
    const documents = readDocuments(generated);
    expect(exported.length).toBeGreaterThan(100);
    expect(documents.size).toBe(exported.length);
    expect(JSON.parse(documents.get('FetchChargeDocument')!)).toMatchObject({ kind: 'Document' });
  });

  it('keeps the deferred-fields metadata of a fragment', () => {
    const fragment = JSON.parse(readDocuments(generated).get('ChargeForChargesTableFieldsFragmentDoc')!);
    expect(fragment.__meta__.deferredFields).toBeDefined();
  });

  it('refuses a file with no documents instead of splitting nothing', () => {
    expect(() => readDocuments('export const Currency = { Ils: "ILS" } as const;')).toThrow(
      /found no documents/,
    );
  });
});

describe('importDocumentsDirectly', () => {
  const documents = new Map([
    ['FooDocument', '{"kind":"Document"}'],
    ['BarFragmentDoc', '{"kind":"Document"}'],
  ]);

  it('moves documents to their own modules and leaves the other names', () => {
    const code = `import { FooDocument, type FooQuery, Currency } from '../../gql/graphql.js';`;
    expect(importDocumentsDirectly(code, documents)).toBe(
      `import { type FooQuery, Currency } from '../../gql/graphql.js'; ` +
        `import { FooDocument } from 'accounter-graphql-document:FooDocument';`,
    );
  });

  it('handles several lines, aliases, the path alias and a missing extension', () => {
    const code = [
      `import {`,
      `  BarFragmentDoc as Bar,`,
      `  FooDocument,`,
      `} from "@/gql/graphql";`,
    ].join('\n');
    expect(importDocumentsDirectly(code, documents)).toBe(
      `import { BarFragmentDoc as Bar } from 'accounter-graphql-document:BarFragmentDoc'; ` +
        `import { FooDocument } from 'accounter-graphql-document:FooDocument';`,
    );
  });

  it('points a re-export at the document module too', () => {
    const code = `export { BarFragmentDoc } from '../../gql/graphql.js';`;
    expect(importDocumentsDirectly(code, documents)).toBe(
      `export { BarFragmentDoc } from 'accounter-graphql-document:BarFragmentDoc';`,
    );
  });

  it('leaves type-only imports, other modules and imports without documents alone', () => {
    const code = [
      `import type { FooDocument } from '../gql/graphql.js';`,
      `import { FooDocument as Other } from '../gql/index.js';`,
      `import { Currency } from '../gql/graphql.js';`,
    ].join('\n');
    expect(importDocumentsDirectly(code, documents)).toBe(code);
  });
});

describe('importFragmentMaskingDirectly', () => {
  it('imports the fragment-masking helpers from their own file, not the index', () => {
    expect(
      importFragmentMaskingDirectly(
        `import { getFragmentData, type FragmentType } from '../../gql/index.js';`,
      ),
    ).toBe(
      `import { getFragmentData, type FragmentType } from '../../gql/fragment-masking.js';`,
    );
    expect(importFragmentMaskingDirectly(`import {\n  makeFragmentData,\n} from "@/gql";`)).toBe(
      `import {\n  makeFragmentData,\n} from "@/gql/fragment-masking.js";`,
    );
  });

  it('leaves an import that names anything else, and other modules', () => {
    const code = [
      `import { getFragmentData, graphql } from '../gql/index.js';`,
      `import { getFragmentData } from '../gql/graphql.js';`,
      `import { getFragmentData } from './not-gql/index.js';`,
    ].join('\n');
    expect(importFragmentMaskingDirectly(code)).toBe(code);
  });

  it('knows every export of the generated fragment-masking file', () => {
    // A helper missing from the list keeps its importer on the index, and `gql.ts` comes back.
    const source = readFileSync(path.join(import.meta.dirname, '../gql/fragment-masking.ts'), 'utf8');
    const exported = new Set(
      [...source.matchAll(/^export (?:type|function) (\w+)/gm)].map(([, name]) => name),
    );
    const rewritten = importFragmentMaskingDirectly(
      `import { ${[...exported].join(', ')} } from '../gql/index.js';`,
    );
    expect(rewritten).toContain('gql/fragment-masking.js');
  });
});
