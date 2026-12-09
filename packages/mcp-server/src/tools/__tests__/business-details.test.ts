import { describe, expect, it, vi } from 'vitest';
import { buildAuthContext, type McpAuthContext } from '../../auth/identity.js';
import type { AuthPrincipal } from '../../auth/token.js';
import { UpstreamGraphQLClient } from '../../upstream/graphql-client.js';
import { getBusinessDetailsTool, splitContactEmails } from '../business-details.js';
import { executeRegisteredTool } from '../execute.js';

function authContext(memberBusinessIds: string[]): McpAuthContext {
  const principal: AuthPrincipal = {
    subject: 'user-1',
    issuer: 'https://tenant.auth0.com/',
    audience: 'aud',
    scopes: ['openid'],
    email: null,
    expiresAt: undefined,
    claims: { sub: 'user-1' },
  };
  return buildAuthContext(
    principal,
    memberBusinessIds.map(memberBusinessId => ({ memberBusinessId, roleId: 'business_owner' })),
  );
}

function clientReturning(response: unknown, capture?: (body: unknown) => void) {
  const fetchImpl = vi.fn(async (_url: string, init: RequestInit) => {
    capture?.(JSON.parse(init.body as string));
    return { ok: true, status: 200, json: async () => response } as unknown as Response;
  });
  return new UpstreamGraphQLClient({
    endpoint: 'http://localhost:4000/graphql',
    timeoutMs: 1000,
    fetchImpl: fetchImpl as unknown as typeof fetch,
  });
}

const run = (client: UpstreamGraphQLClient, rawArgs: unknown) =>
  executeRegisteredTool({
    tool: getBusinessDetailsTool,
    rawArgs,
    auth: authContext(['b1']),
    correlationId: 'c',
    client,
    authorization: 'Bearer t',
  });

const LTD = {
  __typename: 'LtdFinancialEntity',
  id: 'b1',
  name: 'Example Software Ltd.',
  ownerId: 'b1',
  hebrewName: 'דוגמה בע"מ',
  governmentId: '515555555',
  isActive: true,
  country: { code: 'ISR', name: 'Israel' },
  address: '1 Example St',
  city: 'Example City',
  zipCode: '1234567',
  email: 'ap@example.com, billing@example.com',
  phoneNumber: '+972-3-000-0000',
  website: 'https://example.com',
};

describe('getBusinessDetailsTool', () => {
  it('returns the contact details and identifiers, in the order asked', async () => {
    let body: { variables: { ids: string[] } } | undefined;
    const client = clientReturning(
      {
        data: {
          businesses: [
            LTD,
            { __typename: 'PersonalFinancialEntity', id: 'p1', name: 'A Person', ownerId: 'b1' },
          ],
        },
      },
      captured => {
        body = captured as typeof body;
      },
    );

    const result = await run(client, { businessIds: ['b1', 'p1', 'b1'] });

    expect(result.isError).toBeUndefined();
    // Duplicates are sent once.
    expect(body?.variables.ids).toEqual(['b1', 'p1']);
    const structured = result.structuredContent as { businesses: unknown[]; totalCount: number };
    expect(structured.totalCount).toBe(2);
    expect(structured.businesses[0]).toEqual({
      id: 'b1',
      name: 'Example Software Ltd.',
      hebrewName: 'דוגמה בע"מ',
      ownerId: 'b1',
      isActive: true,
      governmentId: '515555555',
      country: { code: 'ISR', name: 'Israel' },
      address: { street: '1 Example St', city: 'Example City', zipCode: '1234567' },
      emails: ['ap@example.com', 'billing@example.com'],
      phoneNumber: '+972-3-000-0000',
      website: 'https://example.com',
    });
    // A business type without the company fields still answers, with them null.
    expect(structured.businesses[1]).toMatchObject({
      id: 'p1',
      governmentId: null,
      address: { street: null, city: null, zipCode: null },
      emails: [],
    });
  });

  it('reports an id that does not resolve as an error', async () => {
    const client = clientReturning({
      errors: [{ message: 'Businesses not found: ID="missing"' }],
      data: null,
    });

    const result = await run(client, { businessIds: ['missing'] });

    expect(result.isError).toBe(true);
  });

  it('requires at least one id', async () => {
    const client = clientReturning({ data: { businesses: [] } });
    const result = await run(client, { businessIds: [] });
    expect(result.isError).toBe(true);
  });
});

describe('splitContactEmails', () => {
  it('splits the comma-separated contacts field and drops blanks', () => {
    expect(splitContactEmails(' a@x.com ,, b@y.com ')).toEqual(['a@x.com', 'b@y.com']);
    expect(splitContactEmails(null)).toEqual([]);
    expect(splitContactEmails('')).toEqual([]);
  });
});
