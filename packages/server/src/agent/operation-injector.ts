import type { Injector } from 'graphql-modules';

/**
 * The operation's injector, for code that runs around a resolver instead of inside it.
 *
 * A resolver is handed `context.injector`. An Envelop plugin that wraps `execute` is not, and nor
 * is a resolver added by a schema transform (`auth-directives.ts`): under `useGraphQLModules` the
 * context they see is the one graphql-modules shares between modules, and the injector is only
 * attached to the per-module copy of it that resolvers receive. The shared context does carry the
 * function that builds those copies, so this asks it for the copy of one module and takes the
 * injector from there.
 *
 * Application-level operation providers (`TenantAwareDBClient`, `AuthContextProvider`) resolve to
 * the same instance from every module's injector, which is what makes this safe to use for the
 * request's database client: a transaction opened through it is the one the resolvers write in.
 *
 * `ɵgetModuleContext` is a graphql-modules internal. If this starts throwing after an upgrade of
 * graphql-modules, look here first.
 */

/** Any module of the application: its operation injector falls back to the application's. */
const MODULE_ID = 'agent';

interface ModulesSharedContext {
  injector?: Injector;
  ɵgetModuleContext?: (moduleId: string, context: unknown) => { injector?: Injector } | undefined;
}

export function operationInjectorOf(context: unknown): Injector {
  const shared = (context ?? {}) as ModulesSharedContext;
  if (shared.injector) {
    return shared.injector;
  }
  const injector =
    typeof shared.ɵgetModuleContext === 'function'
      ? shared.ɵgetModuleContext(MODULE_ID, shared)?.injector
      : undefined;
  if (!injector) {
    throw new Error(
      'No operation injector on the execution context. Register this plugin before useGraphQLModules, so that it runs inside the execution graphql-modules sets up.',
    );
  }
  return injector;
}
