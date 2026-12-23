import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ScopeProvider } from '../../auth/providers/scope.provider.js';
import { emailIngestionAliasResolver } from '../resolvers/email-ingestion-alias.resolver.js';
import { emailIngestionSenderTagRulesResolver } from '../resolvers/email-ingestion-sender-tag-rules.resolver.js';

/** What `pg` throws for a rejected statement: its own fields are enumerable, so JSON shows them. */
const databaseError = Object.assign(new Error('new row violates check constraint'), {
  code: '23514',
  detail: 'Failing row contains (secret-row-value).',
  table: 'some_internal_table',
});

const injector = {
  get: (token: unknown) =>
    token === ScopeProvider
      ? { resolveWriteTarget: async () => 'tenant-1' }
      : new Proxy({}, { get: () => () => Promise.reject(databaseError) }),
} as unknown as Injector;

type Resolver = (...args: unknown[]) => Promise<unknown>;

const aliases = emailIngestionAliasResolver.Mutation;
const rules = emailIngestionSenderTagRulesResolver.Mutation;

describe('a database error in an email ingestion settings mutation', () => {
  const consoleError = vi.spyOn(console, 'error');
  beforeEach(() => {
    consoleError.mockReset();
  });
  afterEach(() => {
    vi.clearAllMocks();
  });

  it.each([
    [
      'Failed to create email alias',
      aliases.createEmailIngestionAlias,
      { input: { alias: 'invoices@acme.example.com', businessId: 'tenant-1' } },
    ],
    [
      'Failed to update email alias',
      aliases.setEmailIngestionAliasActive,
      { id: 'alias-1', isActive: false },
    ],
    [
      'Failed to create sender tag rule',
      rules.createEmailIngestionSenderTagRule,
      { input: { senderEmail: 'billing@acme.example.com', tagId: 'tag-1', businessId: 'tenant-1' } },
    ],
    [
      'Failed to update sender tag rule',
      rules.setEmailIngestionSenderTagRuleActive,
      { id: 'rule-1', isActive: false },
    ],
    ['Failed to delete sender tag rule', rules.deleteEmailIngestionSenderTagRule, { id: 'rule-1' }],
  ])('%s: is logged, and none of it reaches the client', async (message, resolver, args) => {
    const error = await (resolver as unknown as Resolver)({}, args, { injector }, {}).then(
      () => undefined,
      (thrown: unknown) => thrown,
    );

    expect(error).toBeInstanceOf(GraphQLError);
    // The error exactly as it goes into the response.
    expect(JSON.parse(JSON.stringify(error))).toEqual({
      message,
      extensions: { code: 'INTERNAL_SERVER_ERROR' },
    });
    expect(consoleError).toHaveBeenCalledExactlyOnceWith(
      `[email-ingestion] ${message}:`,
      databaseError,
    );
  });
});
