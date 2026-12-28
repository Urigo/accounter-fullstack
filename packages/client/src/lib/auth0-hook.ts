import { useAuth0 as useAuth0OfSdk } from '@auth0/auth0-react';

/**
 * Auth0's hook, for the code that every build has. One that does not sign people in with Auth0 gets
 * none, and so does not carry the SDK. That takes the condition written out here: the bundler does
 * not see through `authMode`.
 */
export const useAuth0: typeof useAuth0OfSdk =
  import.meta.env.VITE_DEV_AUTH === '1' || import.meta.env.VITE_AUTH_SESSIONS === '1'
    ? withoutAuth0
    : useAuth0OfSdk;

function withoutAuth0(): never {
  throw new Error('This build does not sign people in with Auth0');
}
