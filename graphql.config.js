export default {
  schema: 'packages/server/src/modules/*/typeDefs/*.graphql.ts',
  documents: [
    'packages/client/src/**/*.{,c,m}{j,t}s{,x}',
    'packages/gmail-listener/src/server-requests.ts',
  ],
  extensions: {
    // What the ESLint GraphQL processor reads from a source file: the client's urql documents (marked
    // with a GraphQL comment) and the server's typeDefs (`gql` from graphql-modules). The client
    // keeps Relay documents (`graphql` tags from `react-relay`) beside its urql ones; the Relay
    // compiler checks those, with directives and naming rules of its own, so no tag is read as
    // GraphQL wherever it comes from. `codegen.ts` reads the client the same way.
    pluckConfig: {
      modules: [{ name: 'graphql-modules', identifier: 'gql' }],
      globalGqlIdentifierName: [],
    },
  },
};
