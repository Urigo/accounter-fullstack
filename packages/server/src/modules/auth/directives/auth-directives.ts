import { defaultFieldResolver, GraphQLError, type GraphQLSchema } from 'graphql';
import { getDirective, MapperKind, mapSchema } from '@graphql-tools/utils';
import { operationInjectorOf } from '../../../agent/operation-injector.js';
import { getLogger, serializeError } from '../../../observability/log.js';
import { closedFieldMessage } from '../../../shared/helpers/limited-roles.js';
import { roleForReading } from '../../../shared/helpers/read-only-role.js';
import { readOnlyAccessError } from '../helpers/read-only-access.helper.js';
import { AuthContextProvider } from '../providers/auth-context.provider.js';

const { log } = getLogger(import.meta.url);

/** What a field asks of its caller. Null for a field that asks nothing. */
type Requirements = {
  /** Every mutation but those below: credentials that allow more than reading. */
  write: boolean;
  /** `@requiresSignIn`: a person, not a program with a key or a token. */
  signIn: boolean;
  /** `@requiresAuth` and the role directives: a member of a business. */
  member: boolean;
  /** `@requiresRole` and `@requiresAnyRole`: each list has a role the caller must hold. */
  roles: string[][];
  /**
   * A field of `Query` or of any other type but `Mutation`. There a read-only member is checked as
   * the role it reads as (`roleForReading`). A mutation is checked against the member's own role,
   * which no directive names, so it stays closed here as well as in the plugin that refuses the
   * whole operation (`useReadOnlyRoles`).
   */
  reads: boolean;
  /**
   * The coordinate of a field of `Query` or `Mutation` that names no role. Not every role may ask
   * for it: see `limited-roles.ts`. Null for any other field.
   */
  namesNoRole: string | null;
};

/**
 * Mutations that change nothing in anyone's books. Feedback is what an assistant tells the people
 * who build this API about the API, and one that only reads meets its gaps just the same.
 */
const OPEN_TO_READ_ONLY_ACCESS: ReadonlySet<string> = new Set(['submitAgentFeedback']);

function requirementsOf(
  schema: GraphQLSchema,
  typeName: string,
  fieldName: string,
  field: Parameters<typeof getDirective>[1],
): Requirements | null {
  const argsOf = (name: string) => getDirective(schema, field, name)?.[0];
  const role: string | undefined = argsOf('requiresRole')?.['role'];
  const anyRole: string[] | undefined = argsOf('requiresAnyRole')?.['roles'];
  const roles = [...(role ? [[role]] : []), ...(anyRole ? [anyRole] : [])];
  const signIn = !!argsOf('requiresSignIn');
  const member = !!argsOf('requiresAuth') || roles.length > 0;
  const reads = typeName !== schema.getMutationType()?.name;
  const write = !reads && !OPEN_TO_READ_ONLY_ACCESS.has(fieldName);
  const isRoot = !reads || typeName === schema.getQueryType()?.name;
  const namesNoRole = isRoot && roles.length === 0 ? `${typeName}.${fieldName}` : null;
  return write || signIn || member ? { write, signIn, member, roles, reads, namesNoRole } : null;
}

function authProviderOf(context: unknown): AuthContextProvider {
  try {
    return operationInjectorOf(context).get(AuthContextProvider);
  } catch (error) {
    log('error', 'auth-directive-has-no-injector', { error: serializeError(error) });
    throw new GraphQLError('Authentication subsystem unavailable', {
      extensions: { code: 'INTERNAL_SERVER_ERROR' },
    });
  }
}

async function assertMeets(requirements: Requirements, auth: AuthContextProvider): Promise<void> {
  const context = await auth.getAuthContext();

  if (requirements.write && context?.readOnly) {
    throw readOnlyAccessError();
  }
  if (requirements.signIn && !(await auth.getCallerIdentity())) {
    throw context?.user
      ? new GraphQLError(
          'Only a person who is signed in can do this. API keys, access tokens and AI assistants cannot.',
          { extensions: { code: 'FORBIDDEN' } },
        )
      : new GraphQLError('Authentication required', { extensions: { code: 'UNAUTHENTICATED' } });
  }
  if (!requirements.member) {
    return;
  }

  if (!context?.user) {
    // Someone who is signed in but belongs to no business is not an authentication failure, and
    // signing in again can never fix it. Telling the two apart lets the web app open onboarding
    // instead of the login page.
    throw (await auth.getCallerIdentity())
      ? new GraphQLError('No workspace is linked to this account', {
          extensions: { code: 'ONBOARDING_REQUIRED' },
        })
      : new GraphQLError('Authentication required', { extensions: { code: 'UNAUTHENTICATED' } });
  }
  const { roleId: ownRole } = context.user;
  const roleId = requirements.reads ? roleForReading(ownRole) : ownRole;
  for (const allowed of requirements.roles) {
    if (!allowed.includes(roleId)) {
      throw new GraphQLError(
        allowed.length === 1
          ? `Requires role: ${allowed[0]}`
          : `Requires one of roles: ${allowed.join(', ')}`,
        { extensions: { code: 'FORBIDDEN' } },
      );
    }
  }
  const closedMessage =
    requirements.namesNoRole && closedFieldMessage(ownRole, requirements.namesNoRole);
  if (closedMessage) {
    throw new GraphQLError(closedMessage, { extensions: { code: 'FORBIDDEN' } });
  }
}

/**
 * Enforces `@requiresAuth`, `@requiresRole`, `@requiresAnyRole` and `@requiresSignIn`, and that
 * credentials which only read run no mutation that changes data, whatever its directives. An
 * employee of the business and the key of a plug-in reach only the root fields that are open to them.
 */
export function authDirectiveTransformer(schema: GraphQLSchema): GraphQLSchema {
  return mapSchema(schema, {
    [MapperKind.OBJECT_FIELD]: (fieldConfig, fieldName, typeName) => {
      const requirements = requirementsOf(schema, typeName, fieldName, fieldConfig);
      if (!requirements) {
        return fieldConfig;
      }
      const { resolve = defaultFieldResolver } = fieldConfig;
      return {
        ...fieldConfig,
        resolve: async (source, args, context, info) => {
          await assertMeets(requirements, authProviderOf(context));
          return resolve(source, args, context, info);
        },
      };
    },
  });
}
