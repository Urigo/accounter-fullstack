import { vi } from 'vitest';
import { AuthContextProvider } from '../../modules/auth/providers/auth-context.provider.js';

/** Runs `call` as if everyone's credentials allowed only reading, as an access token can. */
export async function withReadOnlyAccess<T>(call: () => Promise<T>): Promise<T> {
  const resolve = AuthContextProvider.prototype.getAuthContext;
  const spy = vi
    .spyOn(AuthContextProvider.prototype, 'getAuthContext')
    .mockImplementation(async function (this: AuthContextProvider) {
      const context = await resolve.call(this);
      return context && { ...context, readOnly: true };
    });
  try {
    return await call();
  } finally {
    spy.mockRestore();
  }
}
