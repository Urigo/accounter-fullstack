/**
 * How many mutations have been answered, by urql or Relay. A list read before the last one may be
 * out of date: an edit anywhere may change a tag, a business or the user context. So a reader
 * remembers the number it was sent under, and a different one later says to ask again
 * (`relay/lookup-query.ts`).
 */
let generation = 0;

export function mutationGeneration(): number {
  return generation;
}

/** Called by both GraphQL clients when a mutation has been answered, or has failed. */
export function noteMutationAnswered(): void {
  generation += 1;
}
