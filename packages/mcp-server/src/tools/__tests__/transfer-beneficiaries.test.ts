import { describe, expect, it, vi } from 'vitest';
import { buildAuthContext, type McpAuthContext } from '../../auth/identity.js';
import type { AuthPrincipal } from '../../auth/token.js';
import { UpstreamGraphQLClient } from '../../upstream/graphql-client.js';
import { executeRegisteredTool } from '../execute.js';
import type { ToolDefinition } from '../registry.js';
import { setTransferBeneficiaryBusinessTool } from '../transfer-beneficiaries-write.js';
import { listTransferBeneficiariesTool } from '../transfer-beneficiaries.js';

const B1 = 'aa000000-0000-4000-8000-000000000001';

function authContext(): McpAuthContext {
  const principal: AuthPrincipal = {
    subject: 'user-1',
    issuer: 'https://tenant.auth0.com/',
    audience: 'aud',
    scopes: ['openid'],
    email: null,
    expiresAt: undefined,
    claims: { sub: 'user-1' },
  };
  return buildAuthContext(principal, [{ memberBusinessId: B1, roleId: 'business_owner' }]);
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

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const run = (tool: ToolDefinition<any>, client: UpstreamGraphQLClient, rawArgs: unknown) =>
  executeRegisteredTool({
    tool,
    rawArgs,
    auth: authContext(),
    correlationId: 'c',
    client,
    authorization: 'Bearer t',
  });

// Synthetic names and accounts only.
const SUPPLIER = {
  id: 'tb1',
  ownerId: B1,
  name: 'EXAMPLE SUPPLIER GMBH',
  account: 'DE00123456780000000000',
  bankName: 'EXAMPLE BANK AG',
  country: 'GERMANY',
  lastTransferDate: '2026-11-02',
  business: { id: 'biz-1', name: 'Example Supplier GmbH' },
};
const NEW_PAYEE = {
  id: 'tb2',
  ownerId: B1,
  name: 'NEW PAYEE LTD',
  account: null,
  bankName: null,
  country: null,
  lastTransferDate: null,
  business: null,
};

describe('listTransferBeneficiariesTool', () => {
  const client = () =>
    clientReturning({ data: { bankTransferBeneficiaries: [SUPPLIER, NEW_PAYEE] } });

  it('lists the saved beneficiaries with the business each one is', async () => {
    const result = await run(listTransferBeneficiariesTool, client(), {});
    expect(result.isError).toBeUndefined();
    const structured = result.structuredContent as { beneficiaries: unknown[]; totalCount: number };
    expect(structured.totalCount).toBe(2);
    expect(structured.beneficiaries).toEqual([SUPPLIER, NEW_PAYEE]);
  });

  it('lists only the beneficiaries left to review', async () => {
    const result = await run(listTransferBeneficiariesTool, client(), { withoutBusiness: true });
    const structured = result.structuredContent as { beneficiaries: Array<{ id: string }> };
    expect(structured.beneficiaries.map(row => row.id)).toEqual(['tb2']);
  });

  it('lists only the beneficiaries that have a business', async () => {
    const result = await run(listTransferBeneficiariesTool, client(), { withoutBusiness: false });
    const structured = result.structuredContent as { beneficiaries: Array<{ id: string }> };
    expect(structured.beneficiaries.map(row => row.id)).toEqual(['tb1']);
  });

  it('filters by name, ignoring case', async () => {
    const result = await run(listTransferBeneficiariesTool, client(), { nameContains: 'supplier' });
    const structured = result.structuredContent as { beneficiaries: Array<{ id: string }> };
    expect(structured.beneficiaries.map(row => row.id)).toEqual(['tb1']);
  });
});

describe('setTransferBeneficiaryBusinessTool', () => {
  it('sets the business and echoes the beneficiary', async () => {
    let body: { query: string; variables: unknown } | undefined;
    const client = clientReturning(
      {
        data: {
          setBankTransferBeneficiaryBusiness: {
            id: 'tb2',
            ownerId: B1,
            name: 'NEW PAYEE LTD',
            account: null,
            business: { id: 'biz-2', name: 'New Payee Ltd' },
          },
        },
      },
      captured => {
        body = captured as typeof body;
      },
    );

    const result = await run(setTransferBeneficiaryBusinessTool, client, {
      memberBusinessId: B1,
      beneficiaryId: 'tb2',
      businessId: 'biz-2',
    });

    expect(result.isError).toBeUndefined();
    expect(body?.query).toMatch(/^\s*mutation\b/);
    expect(body?.variables).toEqual({ id: 'tb2', businessId: 'biz-2' });
    expect(result.structuredContent).toMatchObject({
      ok: true,
      action: 'set_transfer_beneficiary_business',
      beneficiaryId: 'tb2',
      beneficiaries: [{ id: 'tb2', business: { id: 'biz-2', name: 'New Payee Ltd' } }],
    });
  });

  it('clears the business with null', async () => {
    let body: { variables: unknown } | undefined;
    const client = clientReturning(
      {
        data: {
          setBankTransferBeneficiaryBusiness: { ...NEW_PAYEE, business: null },
        },
      },
      captured => {
        body = captured as typeof body;
      },
    );

    const result = await run(setTransferBeneficiaryBusinessTool, client, {
      memberBusinessId: B1,
      beneficiaryId: 'tb2',
      businessId: null,
    });

    expect(result.isError).toBeUndefined();
    expect(body?.variables).toEqual({ id: 'tb2', businessId: null });
  });

  it('needs the business to set, or null', async () => {
    const result = await run(setTransferBeneficiaryBusinessTool, clientReturning({ data: {} }), {
      memberBusinessId: B1,
      beneficiaryId: 'tb2',
    });
    expect(result.isError).toBe(true);
  });
});
