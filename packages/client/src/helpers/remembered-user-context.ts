/**
 * Where the last user context read in this browser is kept, for route loaders that start a tab's
 * data before a new one is read (`rememberedUserContext` in `router/loaders/root-loader.ts`).
 * A module of its own so that signing out can forget it without importing the loaders.
 */
export const REMEMBERED_USER_CONTEXT_KEY = 'accounter:lastUserContext';
