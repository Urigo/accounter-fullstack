import { useState } from 'react';

/**
 * What a query answered last without an error. Reading again after a change and failing leaves the
 * screen as it was, instead of emptying it. Until there was such an answer it is what came with the
 * error, if anything did.
 */
export function useLastAnswer<T>(data: T | null | undefined, error: unknown): T | undefined {
  const [last, setLast] = useState<T>();
  const answer = error ? undefined : (data ?? undefined);
  if (answer !== undefined && answer !== last) {
    setLast(answer);
  }
  return answer ?? last ?? data ?? undefined;
}
