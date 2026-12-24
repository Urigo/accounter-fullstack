import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mutate, type MutationNode } from '../use-mutation.js';

vi.mock('../../providers/urql.js', () => ({
  getAuthHeaders: async () => ({}),
  onGraphqlClientReset: () => () => undefined,
  refreshAuth: async () => undefined,
  resolveGraphQLUrl: () => 'http://api.test/graphql',
  hasUnauthenticatedError: () => false,
}));
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));

type AnyMutation = { response: Record<string, unknown>; variables: Record<string, unknown> };
type Artifact = {
  default: MutationNode<AnyMutation> & {
    params: { name: string; text: string };
    fragment: { argumentDefinitions: readonly { name: string }[] };
  };
};

const artifacts = Object.values(
  import.meta.glob<Artifact>('../__generated__/*Mutation.graphql.ts', { eager: true }),
).map(module => module.default);

/** The variables of each request, as the server would read them. */
let bodies: Record<string, unknown>[] = [];

beforeEach(() => {
  bodies = [];
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    bodies.push(JSON.parse(init.body as string).variables);
    return Response.json({ errors: [{ message: 'refused' }], data: null });
  });
  return () => vi.unstubAllGlobals();
});

describe('the variables a save sends', () => {
  // Relay sends `null` for a variable nobody gave, and the server clears a field on `null`: renaming
  // a deposit would have cleared its dates.
  it.each(artifacts.map(artifact => [artifact.params.name, artifact] as const))(
    '%s: only those its caller gave',
    async (_name, artifact) => {
      const names = artifact.fragment.argumentDefinitions.map(({ name }) => name);
      const [first, second] = names;
      const given: Record<string, unknown> = first ? { [first]: 'value' } : {};

      await mutate(artifact, given);
      expect(bodies.at(-1)).toEqual(given);

      // Left out by an explicit `undefined`, and cleared on purpose by a `null`.
      if (second) {
        await mutate(artifact, { ...given, [second]: undefined });
        expect(bodies.at(-1)).toEqual(given);
        await mutate(artifact, { ...given, [second]: null });
        expect(bodies.at(-1)).toEqual({ ...given, [second]: null });
      }
    },
  );
});
