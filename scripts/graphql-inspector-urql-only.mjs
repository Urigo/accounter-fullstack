/**
 * Loaded by `yarn graphql:validate` and `yarn graphql:coverage` (`graphql-inspector --require`), so
 * the inspector reads only the client's urql documents.
 *
 * The client keeps two kinds of GraphQL beside each other: urql documents, marked with a
 * `GraphQL` comment, and Relay's, in `graphql` tags from `react-relay`. Relay's use directives and
 * fragment names only the Relay compiler knows, which checks them itself. The inspector has no
 * option for which tags it reads, so this sets the same pluck config `codegen.ts` uses for the
 * client: no tag, only the comment.
 *
 * The inspector loads files through the CommonJS build of the code file loader, so that is the one
 * patched here.
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { CodeFileLoader } = require('@graphql-tools/code-file-loader');

const URQL_ONLY = { globalGqlIdentifierName: [], modules: [] };
const getMergedOptions = CodeFileLoader.prototype.getMergedOptions;

CodeFileLoader.prototype.getMergedOptions = function urqlOnly(options) {
  const merged = getMergedOptions.call(this, options);
  return { ...merged, pluckConfig: { ...merged.pluckConfig, ...URQL_ONLY } };
};
