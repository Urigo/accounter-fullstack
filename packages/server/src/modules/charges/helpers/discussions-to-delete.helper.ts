import { GraphQLError } from 'graphql';

/** The error code of a delete refused because `discussionsToDelete` is not the actual number. */
export const DISCUSSIONS_TO_DELETE_MISMATCH = 'DISCUSSIONS_TO_DELETE_MISMATCH';

function discussions(count: number): string {
  return `${count} ${count === 1 ? 'discussion' : 'discussions'}`;
}

/**
 * The refusal of a delete that would take discussions the caller did not count
 * (`docs/charge-discussions/design.md` §6, L2). It states the actual number, in the message and in
 * `extensions.discussions`, so a client can show it and an agent can report it before it asks
 * again; `extensions.code` is `DISCUSSIONS_TO_DELETE_MISMATCH`.
 *
 * `item` names what is being deleted, for example `charge "<id>"`.
 */
export function discussionsToDeleteMismatch(
  item: string,
  actual: number,
  given: number | null | undefined,
): GraphQLError {
  const stated =
    given == null ? 'discussionsToDelete was not given' : `discussionsToDelete was ${given}`;
  const fix =
    actual === 0
      ? 'Omit discussionsToDelete, or send 0.'
      : `To delete them, with all their messages, send discussionsToDelete: ${actual}.`;
  return new GraphQLError(
    `Not deleted: ${item} has ${discussions(actual)} of its own, and ${stated}. Nothing was changed. ${fix}`,
    { extensions: { code: DISCUSSIONS_TO_DELETE_MISMATCH, discussions: actual } },
  );
}
