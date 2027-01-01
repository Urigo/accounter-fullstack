import { useCallback, useEffect, useState } from 'react';
import { AuthApiError, authErrorCode } from '../lib/auth-api.js';

export type AuthAttempt = {
  /** The name of the call under way. */
  pending: string | null;
  /** The code of the last refusal, which `authErrorText` words. */
  error: string | null;
  /**
   * Makes a call. One that resolves to `'leaving'` stays pending, since another page is loading and
   * the buttons must not come back for that moment.
   */
  attempt: (name: string, call: () => Promise<'leaving' | void>) => Promise<void>;
};

/** Makes the calls behind the buttons of a sign-in screen, and keeps why the last one was refused. */
export function useAuthAttempt(initialError: string | null = null): AuthAttempt {
  const [state, setState] = useState<{ pending: string | null; error: string | null }>({
    pending: null,
    error: initialError,
  });

  useEffect(() => {
    // The browser's Back button can bring a page back just as it was left.
    const onPageShow = (event: PageTransitionEvent): void => {
      if (event.persisted) {
        setState(previous => ({ ...previous, pending: null }));
      }
    };
    window.addEventListener('pageshow', onPageShow);
    return () => window.removeEventListener('pageshow', onPageShow);
  }, []);

  const attempt = useCallback<AuthAttempt['attempt']>(async (name, call) => {
    setState({ pending: name, error: null });
    try {
      if ((await call()) !== 'leaving') {
        setState({ pending: null, error: null });
      }
    } catch (error) {
      if (!(error instanceof AuthApiError)) {
        console.error('Signing in failed:', error);
      }
      setState({ pending: null, error: authErrorCode(error) });
    }
  }, []);

  return { ...state, attempt };
}
