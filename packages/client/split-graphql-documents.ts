import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';

/**
 * Gives every document in the generated `src/gql/graphql.ts` a module of its own in a production
 * build, so it is loaded with the chunk of the screen that uses it instead of the entry chunk.
 *
 * `graphql.ts` holds all 450-odd documents of the app as AST literals. A bundler never splits a
 * module across chunks, and the entry chunk needs that module (for its enums, if nothing else), so
 * every document any screen used went into the entry chunk: each page load downloaded and parsed
 * the documents of every screen.
 *
 * The plugin rewrites the imports instead of the generated module: `import { FooDocument } from
 * '…/gql/graphql.js'` becomes an import from a module holding only `FooDocument`. A re-export from
 * `graphql.ts` is not enough, since the bundler then still counts every document as part of that
 * module. The documents left in `graphql.ts` are no longer imported by anything, and the build
 * drops them.
 *
 * The helpers of `gql/fragment-masking.ts` (`getFragmentData` and the rest) are imported from that
 * file too, not from `gql/index.ts`. The index also re-exports `gql/gql.ts`, which imports
 * `graphql.ts` as a namespace for its map of every document. Wherever the bundler puts `gql.ts` in
 * another chunk than `graphql.ts`, it keeps that namespace whole, and every document with it; the
 * app does not use that map, so nothing needs `gql.ts` once the helpers come from their own file.
 *
 * Only the build is changed. The dev server keeps the generated file as it is, which spares it
 * hundreds of extra module requests, and type-checking never sees this plugin.
 */
export function splitGraphqlDocuments(): Plugin {
  let generatedFile = '';
  let documents = new Map<string, string>();
  return {
    name: 'accounter:split-graphql-documents',
    apply: 'build',
    // Before the TypeScript transform, while the imports still read as written.
    enforce: 'pre',
    configResolved(config) {
      generatedFile = path.join(config.root, 'src/gql/graphql.ts');
    },
    buildStart() {
      documents = readDocuments(readFileSync(generatedFile, 'utf8'));
    },
    transform(code, id) {
      if (!/\.[cm]?tsx?$/.test(id.split('?')[0]) || !code.includes('/gql')) {
        return null;
      }
      const rewritten = importFragmentMaskingDirectly(importDocumentsDirectly(code, documents));
      return rewritten === code ? null : { code: rewritten, map: null };
    },
    resolveId(source) {
      return source.startsWith(DOCUMENT_PREFIX) ? `\0${source}` : null;
    },
    load(id) {
      if (!id.startsWith(`\0${DOCUMENT_PREFIX}`)) {
        return null;
      }
      const name = id.slice(DOCUMENT_PREFIX.length + 1);
      const literal = documents.get(name);
      if (literal === undefined) {
        this.error(`No generated GraphQL document named ${name}`);
      }
      return { code: `export const ${name} = ${literal};\n`, moduleSideEffects: false };
    },
  };
}

const DOCUMENT_PREFIX = 'accounter-graphql-document:';

/**
 * One generated document per line:
 * `export const NameDocument = {"kind":"Document",…} as unknown as DocumentNode<…>;`
 * (fragments end in `FragmentDoc`, and a fragment with deferred fields starts with `{"__meta__"`).
 */
const DOCUMENT_LINE =
  /^export const ([A-Za-z_$][\w$]*) = (\{"(?:kind|__meta__)":.*\}) as unknown as DocumentNode<.*>;$/;

/** The documents in the generated module, by export name, each as its JSON literal. */
export function readDocuments(generated: string): Map<string, string> {
  const documents = new Map<string, string>();
  for (const line of generated.split('\n')) {
    const match = DOCUMENT_LINE.exec(line);
    if (match) {
      documents.set(match[1], match[2]);
    }
  }
  if (documents.size === 0) {
    // The generated layout changed and nothing matched: say so rather than quietly shipping
    // every document in the entry chunk again.
    throw new Error(
      'split-graphql-documents: found no documents in src/gql/graphql.ts; has the codegen output format changed?',
    );
  }
  return documents;
}

/** `import { … } from '…/gql/graphql.js';`, and the same with `export`. */
const NAMED_FROM_GENERATED =
  /\b(import|export)(\s+type)?\s*\{([^}]*)\}\s*from\s*(['"])([^'"]*\/gql\/graphql(?:\.js)?)\4\s*;?/g;

/**
 * Points every import (and re-export) of a document from the generated module at the document's
 * own module. Other names, types among them, stay with the generated module.
 */
export function importDocumentsDirectly(code: string, documents: Map<string, string>): string {
  return code.replace(
    NAMED_FROM_GENERATED,
    (
      statement: string,
      keyword: string,
      typeOnly: string | undefined,
      list: string,
      quote: string,
      from: string,
    ) => {
      if (typeOnly) {
        return statement;
      }
      const kept: string[] = [];
      const direct: string[] = [];
      for (const raw of list.split(',')) {
        const specifier = raw.trim();
        if (!specifier) {
          continue;
        }
        const [name] = specifier.split(/\s+as\s+/);
        if (documents.has(name)) {
          direct.push(`${keyword} { ${specifier} } from '${DOCUMENT_PREFIX}${name}';`);
        } else {
          kept.push(specifier);
        }
      }
      if (direct.length === 0) {
        return statement;
      }
      const rest =
        kept.length > 0 ? [`${keyword} { ${kept.join(', ')} } from ${quote}${from}${quote};`] : [];
      return [...rest, ...direct].join(' ');
    },
  );
}

/** What `gql/fragment-masking.ts` exports, which `gql/index.ts` re-exports with `gql/gql.ts`. */
const FRAGMENT_MASKING = new Set([
  'FragmentType',
  'getFragmentData',
  'makeFragmentData',
  'isFragmentReady',
]);

/** `import { … } from '…/gql/index.js'` (or `'…/gql'`), and the same with `export`. */
const NAMED_FROM_INDEX =
  /\b(import|export)(\s+type)?\s*\{([^}]*)\}\s*from\s*(['"])([^'"]*\/gql)(?:\/index(?:\.js)?)?\4\s*;?/g;

/**
 * Points an import of the fragment-masking helpers from the generated index at the file that
 * defines them, so the build never loads `gql/gql.ts` for them. An import that also names anything
 * else is left alone.
 */
export function importFragmentMaskingDirectly(code: string): string {
  return code.replace(
    NAMED_FROM_INDEX,
    (
      statement: string,
      keyword: string,
      typeOnly: string | undefined,
      list: string,
      quote: string,
      gql: string,
    ) => {
      const names = list
        .split(',')
        .map(
          specifier =>
            specifier
              .trim()
              .replace(/^type\s+/, '')
              .split(/\s+as\s+/)[0],
        )
        .filter(Boolean);
      if (names.length === 0 || !names.every(name => FRAGMENT_MASKING.has(name))) {
        return statement;
      }
      return `${keyword}${typeOnly ?? ''} {${list}} from ${quote}${gql}/fragment-masking.js${quote};`;
    },
  );
}
