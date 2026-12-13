import { createHash, createHmac, hkdfSync, timingSafeEqual } from 'node:crypto';
import { Kind, print, visit, type DocumentNode } from 'graphql';

/**
 * Confirmation tokens for destructive mutations sent by agents.
 *
 * An agent that sends a mutation marked `@agent(destructive: true)` does not get it applied the
 * first time. It gets a preview (a dry run) and a token. Sending the same operation again with the
 * token applies it. The point is the step in between: the agent's client shows a person what is
 * about to happen, in the preview's own data, before anything is changed.
 *
 * A token is a MAC, not a stored record, so any server instance can check it:
 *
 * - It is bound to who asked (the acting user and the business written to) and to exactly what
 *   was previewed: the document, the operation name and the variables. Changing any of them
 *   invalidates it, so a preview of one thing cannot confirm another.
 * - It expires after a few minutes.
 * - It is not single-use. Within its lifetime it confirms the same operation by the same caller
 *   again, which is what was previewed and approved.
 *
 * What it is not: proof that a person approved. The agent holds the token and can send it back
 * unprompted. It guarantees that a preview was produced first and that what runs is what was
 * previewed; whether a person saw it is up to the agent's client.
 */

export interface ConfirmationToken {
  token: string;
  /** ISO 8601 */
  expiresAt: string;
}

/** What a token confirms: the operation exactly as the caller sent it. */
export interface OperationIdentity {
  document: DocumentNode;
  operationName?: string | null;
  variables?: Record<string, unknown> | null;
}

export interface Confirmations {
  issue(principal: string, operation: OperationIdentity): ConfirmationToken;
  verify(token: string, principal: string, operation: OperationIdentity): boolean;
}

export interface ConfirmationsOptions {
  /** Key material. The signing key is derived from it, so it can be a secret with another use. */
  secret: string | Uint8Array;
  /**
   * Goes into the key derivation, so two applications that share a secret do not accept each
   * other's tokens. Changing it invalidates the tokens that are out.
   */
  namespace?: string;
  ttlMs?: number;
  now?: () => number;
}

const VERSION = 'c1';
const DEFAULT_NAMESPACE = 'yoga-plugin-agent-api/confirmation/v1';
const DEFAULT_TTL_MS = 10 * 60 * 1000;

export function createConfirmations(options: ConfirmationsOptions): Confirmations {
  const key = Buffer.from(
    hkdfSync(
      'sha256',
      typeof options.secret === 'string' ? Buffer.from(options.secret, 'utf8') : options.secret,
      Buffer.alloc(0),
      options.namespace ?? DEFAULT_NAMESPACE,
      32,
    ),
  );
  const ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;
  const now = options.now ?? Date.now;

  const mac = (expires: number, principal: string, operation: OperationIdentity) =>
    createHmac('sha256', key)
      .update([VERSION, String(expires), principal, operationDigest(operation)].join('\n'))
      .digest();

  return {
    issue(principal, operation) {
      const expires = now() + ttlMs;
      return {
        token: `${VERSION}.${expires.toString(36)}.${mac(expires, principal, operation).toString('base64url')}`,
        expiresAt: new Date(expires).toISOString(),
      };
    },
    verify(token, principal, operation) {
      const [version, expiresPart, macPart, ...rest] = token.trim().split('.');
      if (version !== VERSION || !expiresPart || !macPart || rest.length) {
        return false;
      }
      const expires = Number.parseInt(expiresPart, 36);
      if (!Number.isSafeInteger(expires) || expires < now()) {
        return false;
      }
      const presented = Buffer.from(macPart, 'base64url');
      const expected = mac(expires, principal, operation);
      return presented.length === expected.length && timingSafeEqual(presented, expected);
    },
  };
}

/**
 * A digest of an operation that is the same for the preview and for the confirmed run: `@dryRun`
 * on the operation is left out, and formatting, comments and the order of variables do not count.
 */
export function operationDigest(operation: OperationIdentity): string {
  const document = visit(operation.document, {
    [Kind.OPERATION_DEFINITION]: node => ({
      ...node,
      directives: node.directives?.filter(directive => directive.name.value !== 'dryRun'),
    }),
  });
  return createHash('sha256')
    .update(print(document))
    .update('\0')
    .update(operation.operationName ?? '')
    .update('\0')
    .update(canonicalJson(operation.variables ?? {}))
    .digest('base64url');
}

/** JSON with object keys in order, so equal values always give equal text. */
function canonicalJson(value: unknown): string {
  if (value === null || value === undefined) {
    return 'null';
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(',')}]`;
  }
  if (isUpload(value)) {
    // An upload is identified by what can be known without reading it.
    return canonicalJson({ $upload: value.name, size: value.size, type: value.type });
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .filter(key => record[key] !== undefined)
      .sort()
      .map(key => `${JSON.stringify(key)}:${canonicalJson(record[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

function isUpload(value: unknown): value is { name: string; size: number; type: string } {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { arrayBuffer?: unknown }).arrayBuffer === 'function' &&
    typeof (value as { size?: unknown }).size === 'number'
  );
}
