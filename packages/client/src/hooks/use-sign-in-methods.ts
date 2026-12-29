import { useCallback, useEffect, useState } from 'react';
import { authErrorCode, fetchSignInMethods, type SignInMethods } from '../lib/auth-api.js';

/** The ways of signing in that the server offers, once it has said so. */
export function useSignInMethods(): {
  methods: SignInMethods | null;
  /** The code of the failure to find out. */
  error: string | null;
  tryAgain: () => void;
} {
  const [methods, setMethods] = useState<SignInMethods | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback((): void => {
    setError(null);
    fetchSignInMethods().then(setMethods, (failure: unknown) => setError(authErrorCode(failure)));
  }, []);
  useEffect(load, [load]);

  return { methods, error, tryAgain: load };
}
