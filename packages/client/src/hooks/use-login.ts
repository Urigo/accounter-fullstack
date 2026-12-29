import { useCallback } from 'react';
import { useNavigate } from 'react-router';
import { ROUTES } from '../router/routes.js';

/** Opens the sign-in screen, which leads to `returnTo` once the person has signed in. */
export function useLogin(): (options?: { returnTo?: string }) => Promise<void> {
  const navigate = useNavigate();

  return useCallback(
    async ({ returnTo = ROUTES.APP_HOME } = {}) => {
      await navigate(ROUTES.LOGIN, { state: { returnTo } });
    },
    [navigate],
  );
}
