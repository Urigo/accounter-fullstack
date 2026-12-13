import type { BusinessMembership, McpAuthContext } from '../auth/identity.js';
import { ToolInputError } from '../errors/taxonomy.js';

/**
 * Which business a call is for.
 *
 * A person says "The Guild", not a UUID, and an agent that has to look the id up first spends a
 * call on it every session. So the tools take `business` as a name or an id, and this turns it
 * into the member business ids the request is scoped to (`X-Business-Scope`). The GraphQL server
 * still decides what that scope may read and write; nothing here grants access.
 *
 * The one rule this adds is about ambiguity, not access: a user who belongs to several businesses
 * has to say which one they mean. A read that silently covers all of them returns their union
 * with nothing in the result to tell the rows apart, which is how totals come out wrong.
 */

/** The value that asks a read to cover every business the user belongs to. */
export const ALL_BUSINESSES = 'all';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** How a membership is shown in a message: its name, or its id when it has none. */
export function businessLabel(membership: BusinessMembership): string {
  return membership.businessName?.trim() || membership.memberBusinessId;
}

function listed(memberships: readonly BusinessMembership[]): string {
  return memberships.map(membership => `"${businessLabel(membership)}"`).join(', ');
}

export interface ResolveBusinessOptions {
  /** A write targets one business, so `"all"` is refused. */
  write: boolean;
}

/**
 * The member business ids `business` stands for, or `undefined` for "the caller's only business"
 * (no narrowing needed). Throws `ToolInputError` with the choices when it cannot tell.
 */
export function resolveBusiness(
  auth: McpAuthContext,
  business: string | undefined,
  options: ResolveBusinessOptions,
): string[] | undefined {
  const memberships = auth.memberships;
  const value = business?.trim();

  if (!value) {
    if (memberships.length <= 1) {
      return undefined;
    }
    throw new ToolInputError(
      `You act for ${memberships.length} businesses: ${listed(memberships)}. Pass "business" with one of them` +
        (options.write ? '.' : `, or "${ALL_BUSINESSES}" to read across all of them.`),
    );
  }

  if (value.toLowerCase() === ALL_BUSINESSES) {
    if (options.write && memberships.length !== 1) {
      throw new ToolInputError(
        `A change is made in one business. Pass "business" with one of: ${listed(memberships)}.`,
      );
    }
    return undefined;
  }

  if (UUID.test(value)) {
    const match = memberships.find(
      membership => membership.memberBusinessId.toLowerCase() === value.toLowerCase(),
    );
    if (match) {
      return [match.memberBusinessId];
    }
    throw new ToolInputError(
      `"${value}" is not a business you act for. Yours: ${listed(memberships)}. ` +
        '"business" is the business whose books you are working in; a customer or supplier is a filter of the query itself.',
    );
  }

  const wanted = normalize(value);
  const exact = memberships.filter(membership => normalize(businessLabel(membership)) === wanted);
  const matches = exact.length
    ? exact
    : memberships.filter(membership => normalize(businessLabel(membership)).includes(wanted));
  if (matches.length === 1) {
    return [matches[0]!.memberBusinessId];
  }
  if (matches.length > 1) {
    throw new ToolInputError(
      `"${value}" matches ${matches.length} of your businesses: ${listed(matches)}. Use the full name or the id.`,
    );
  }
  throw new ToolInputError(
    `"${value}" is not a business you act for. Yours: ${listed(memberships)}. ` +
      '"business" is the business whose books you are working in; a customer or supplier is a filter of the query itself.',
  );
}

/** Case, accents and punctuation do not distinguish two business names. */
function normalize(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** The businesses a resolved scope covers, by name, for the first line of a result. */
export function scopeLabel(auth: McpAuthContext, memberBusinessIds: readonly string[]): string {
  const byId = new Map(
    auth.memberships.map(membership => [membership.memberBusinessId, membership]),
  );
  return memberBusinessIds
    .map(id => {
      const membership = byId.get(id);
      return membership ? businessLabel(membership) : id;
    })
    .join(', ');
}
