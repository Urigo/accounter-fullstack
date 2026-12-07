import type { McpErrorCode } from '../errors/taxonomy.js';
import type { GraphQLErrorEntry, GraphQLResponse } from './upstream.js';

/**
 * The parts of a GraphQL response that are not data, as text for a model: errors with the
 * definition they are about, what a transaction did, and how to confirm a previewed change.
 *
 * The server's own words are kept. An agent that wrote the operation can only fix it from the
 * real message, and a paraphrase here would have to be kept true to every message the server can
 * produce.
 */

/** Maps a response key of a combined `each` operation back to the entry it belongs to. */
export type PathMapper = (path: ReadonlyArray<string | number>) => string;

export const plainPath: PathMapper = path => path.join('.');

export interface RenderedErrors {
  text: string;
  codes: string[];
}

export function renderErrors(
  errors: readonly GraphQLErrorEntry[],
  mapPath: PathMapper = plainPath,
): RenderedErrors {
  const lines: string[] = [];
  const hints = new Map<string, string>();
  const codes: string[] = [];
  for (const [index, error] of errors.entries()) {
    const code = typeof error.extensions?.code === 'string' ? error.extensions.code : null;
    if (code) {
      codes.push(code);
    }
    const where = error.path?.length ? ` (at ${mapPath(error.path)})` : '';
    const label = errors.length > 1 ? `${index + 1}. ` : '';
    lines.push(`${label}${error.message}${where}${code ? ` [${code}]` : ''}`);
    const hint = error.extensions?.hint;
    if (hint?.sdl && !hints.has(hint.coordinate)) {
      hints.set(hint.coordinate, hint.sdl);
    }
  }
  for (const [coordinate, sdl] of hints) {
    lines.push('', `Definition of ${coordinate}:`, sdl.trim());
  }
  return { text: lines.join('\n'), codes: [...new Set(codes)] };
}

const VALIDATION_CODES = new Set([
  'GRAPHQL_VALIDATION_FAILED',
  'GRAPHQL_PARSE_FAILED',
  'BAD_USER_INPUT',
  'OPERATION_TOO_COMPLEX',
  'TRANSACTION_UNSUPPORTED',
]);
const AUTHORIZATION_CODES = new Set(['FORBIDDEN', 'AGENT_FORBIDDEN']);

/** The taxonomy code a failed GraphQL call is counted under in the usage metrics. */
export function taxonomyCodeOf(codes: readonly string[]): McpErrorCode {
  if (codes.some(code => VALIDATION_CODES.has(code))) {
    return 'VALIDATION_ERROR';
  }
  if (codes.includes('UNAUTHENTICATED')) {
    return 'AUTHENTICATION_ERROR';
  }
  if (codes.some(code => AUTHORIZATION_CODES.has(code))) {
    return 'AUTHORIZATION_ERROR';
  }
  return 'UPSTREAM_ERROR';
}

export const CONFIRMATION_REQUIRED = 'AGENT_CONFIRMATION_REQUIRED';

export type Confirmation = NonNullable<NonNullable<GraphQLResponse['extensions']>['confirmation']>;

/**
 * What to do with a confirmation token, in the tool's own terms.
 *
 * `bare` is for a preview that says no more than "it would succeed" (a delete answers `true`):
 * the agent is about to describe the change to the user, and has nothing to describe it from.
 */
export function renderConfirmation(
  confirmation: Confirmation,
  previewed: boolean,
  bare = false,
): string {
  const until = confirmation.expiresAt ? ` It is valid until ${confirmation.expiresAt}.` : '';
  const fields = confirmation.fields?.length ? ` (${confirmation.fields.join(', ')})` : '';
  return [
    `This change is destructive${fields}, so it runs in two steps.`,
    previewed
      ? 'Step 1 is done: what follows is a preview of the result. Nothing was saved.' +
        (bare
          ? ' The preview says only that the change would go through: to tell the user what it removes or changes, read the record itself first.'
          : '')
      : 'It cannot be previewed, because it has effects outside the database. Nothing has run.',
    'Step 2: tell the user what is about to change and, if they agree, call accounter_mutate again ' +
      `with exactly the same arguments (without "dryRun") plus "confirm": "${confirmation.token}".${until}`,
  ].join('\n');
}
