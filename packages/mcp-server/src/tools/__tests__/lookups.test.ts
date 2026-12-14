import { describe, expect, it, vi } from 'vitest';
import { buildAuthContext, type McpAuthContext } from '../../auth/identity.js';
import type { AuthPrincipal } from '../../auth/token.js';
import { UpstreamGraphQLClient } from '../../upstream/graphql-client.js';
import { executeRegisteredTool } from '../execute.js';
import {
  listBusinessesTool,
  listSortCodesTool,
  listTagsTool,
  listTaxCategoriesTool,
} from '../lookups.js';

function authContext(memberBusinessIds: string[]): McpAuthContext {
  const principal: AuthPrincipal = {
    subject: 'user-1',
    issuer: 'https://tenant.auth0.com/',
    audience: 'aud',
    scopes: [],
    email: null,
    expiresAt: undefined,
    claims: { sub: 'user-1' },
  };
  return buildAuthContext(
    principal,
    memberBusinessIds.map(memberBusinessId => ({ memberBusinessId, roleId: 'accountant' })),
  );
}

function clientReturning(data: unknown, capture?: (init: RequestInit) => void) {
  const fetchImpl = vi.fn(async (_url: string, init: RequestInit) => {
    capture?.(init);
    return { ok: true, status: 200, json: async () => ({ data }) } as unknown as Response;
  });
  return new UpstreamGraphQLClient({
    endpoint: 'http://localhost:4000/graphql',
    timeoutMs: 1000,
    fetchImpl: fetchImpl as unknown as typeof fetch,
  });
}

const runTool = (
  tool:
    | typeof listTagsTool
    | typeof listTaxCategoriesTool
    | typeof listSortCodesTool
    | typeof listBusinessesTool,
  client: UpstreamGraphQLClient,
  auth: McpAuthContext,
  rawArgs: unknown,
) => executeRegisteredTool({ tool, rawArgs, auth, correlationId: 'c', client, authorization: 'Bearer t' });

describe('listTagsTool', () => {
  const client = () =>
    clientReturning({
      allTags: [
        { id: '3', name: 'Zebra', namePath: ['Zebra'] },
        { id: '1', name: 'apple', namePath: ['apple'] },
        { id: '2', name: 'Banana', namePath: ['food', 'Banana'] },
      ],
    });

  it('returns tags sorted by name (case-insensitive), then id', async () => {
    const result = await runTool(listTagsTool, client(), authContext(['b1']), {});
    const names = (result.structuredContent as { tags: Array<{ name: string }> }).tags.map(t => t.name);
    expect(names).toEqual(['apple', 'Banana', 'Zebra']);
  });

  it('filters by nameContains (case-insensitive)', async () => {
    const result = await runTool(listTagsTool, client(), authContext(['b1']), { nameContains: 'an' });
    const structured = result.structuredContent as {
      tags: Array<{ name: string }>;
      totalCount: number;
    };
    expect(structured.tags.map(t => t.name)).toEqual(['Banana']);
    expect(structured.totalCount).toBe(1);
  });

  it('caps results and flags truncation', async () => {
    const result = await runTool(listTagsTool, client(), authContext(['b1']), { limit: 2 });
    const structured = result.structuredContent as {
      tags: unknown[];
      totalCount: number;
      truncated: boolean;
      continuation: { reason: string };
    };
    expect(structured.tags).toHaveLength(2);
    expect(structured.totalCount).toBe(3);
    expect(structured.truncated).toBe(true);
    expect(structured.continuation.reason).toBe('result_cap');
  });

  it('enforces business scope (denies a caller with no memberships)', async () => {
    const result = await runTool(listTagsTool, client(), authContext([]), {});
    expect(result.isError).toBe(true);
    expect((result.structuredContent as { code: string }).code).toBe('AUTHORIZATION_ERROR');
  });

  it('rejects unknown input fields', async () => {
    const result = await runTool(listTagsTool, client(), authContext(['b1']), { bogus: 1 });
    expect(result.isError).toBe(true);
    expect((result.structuredContent as { code: string }).code).toBe('VALIDATION_ERROR');
  });
});

describe('listTaxCategoriesTool', () => {
  const client = () =>
    clientReturning({
      taxCategories: [
        {
          id: '1',
          name: 'Income',
          irsCode: 100,
          isActive: true,
          sortCode: { key: 900, name: 'Revenue' },
        },
        { id: '2', name: 'Assets', irsCode: null, isActive: false, sortCode: null },
      ],
    });

  it('returns tax categories sorted by name with fields limited to the use case', async () => {
    const result = await runTool(listTaxCategoriesTool, client(), authContext(['b1']), {});
    const rows = (
      result.structuredContent as {
        taxCategories: Array<{
          name: string;
          irsCode: number | null;
          isActive: boolean;
          sortCode: { key: number; name: string | null } | null;
        }>;
      }
    ).taxCategories;
    expect(rows).toEqual([
      { id: '2', name: 'Assets', irsCode: null, isActive: false, sortCode: null },
      {
        id: '1',
        name: 'Income',
        irsCode: 100,
        isActive: true,
        sortCode: { key: 900, name: 'Revenue' },
      },
    ]);
  });

  it('filters to active categories when activeOnly is set', async () => {
    const result = await runTool(listTaxCategoriesTool, client(), authContext(['b1']), {
      activeOnly: true,
    });
    const rows = (result.structuredContent as { taxCategories: Array<{ name: string }> }).taxCategories;
    expect(rows.map(r => r.name)).toEqual(['Income']);
  });
});

describe('listSortCodesTool', () => {
  const client = () =>
    clientReturning({
      allSortCodes: [
        { id: 'b1|930', key: 930, name: 'Marketing', ownerId: 'b1', defaultIrsCode: 300 },
        { id: 'b1|910', key: 910, name: 'Revenue', ownerId: 'b1', defaultIrsCode: 100 },
        // Unnamed and with no inherited IRS code: both are real upstream states,
        // and both must survive as `null` rather than becoming '' or 0.
        { id: 'b1|920', key: 920, name: null, ownerId: 'b1', defaultIrsCode: null },
        // Another owner's chart of accounts, reusing a key — `key` is unique per
        // owner, not globally, which is why the tie-break exists.
        { id: 'b2|910', key: 910, name: 'Revenue', ownerId: 'b2', defaultIrsCode: 100 },
      ],
    });

  it('returns sort codes ordered by numeric key, then ownerId', async () => {
    const result = await runTool(listSortCodesTool, client(), authContext(['b1', 'b2']), {});
    const rows = (
      result.structuredContent as { sortCodes: Array<{ key: number; ownerId: string }> }
    ).sortCodes;

    expect(rows.map(row => [row.key, row.ownerId])).toEqual([
      [910, 'b1'],
      [910, 'b2'],
      [920, 'b1'],
      [930, 'b1'],
    ]);
  });

  it('keeps a missing name and a missing defaultIrsCode as null', async () => {
    const result = await runTool(listSortCodesTool, client(), authContext(['b1']), { keys: [920] });
    const rows = (result.structuredContent as { sortCodes: unknown[] }).sortCodes;

    expect(rows).toEqual([
      { id: 'b1|920', key: 920, name: null, ownerId: 'b1', defaultIrsCode: null },
    ]);
  });

  it('filters by keys', async () => {
    const result = await runTool(listSortCodesTool, client(), authContext(['b1', 'b2']), {
      keys: [930],
    });
    const structured = result.structuredContent as {
      sortCodes: Array<{ name: string | null }>;
      totalCount: number;
    };

    expect(structured.sortCodes.map(row => row.name)).toEqual(['Marketing']);
    expect(structured.totalCount).toBe(1);
  });

  it('filters by nameContains (case-insensitive) and never matches an unnamed code', async () => {
    const result = await runTool(listSortCodesTool, client(), authContext(['b1']), {
      nameContains: 'reven',
    });
    const structured = result.structuredContent as {
      sortCodes: Array<{ key: number }>;
      totalCount: number;
    };

    // 920 has no name, so a name search excludes it rather than treating its
    // null as an empty string that matches everything.
    expect(structured.sortCodes.map(row => row.key)).toEqual([910]);
    expect(structured.totalCount).toBe(1);
  });

  /**
   * The defense-in-depth owner filter, which is what makes `memberBusinessIds`
   * narrowing observable here: the upstream query takes no arguments, so a row
   * belonging to an owner outside the resolved scope must be dropped locally or
   * it reaches the caller.
   */
  it('drops rows owned outside the resolved scope', async () => {
    const result = await runTool(listSortCodesTool, client(), authContext(['b1', 'b2']), {
      memberBusinessIds: ['b2'],
    });
    const structured = result.structuredContent as {
      sortCodes: Array<{ id: string; ownerId: string }>;
      totalCount: number;
    };

    expect(structured.sortCodes.map(row => row.id)).toEqual(['b2|910']);
    expect(structured.totalCount).toBe(1);
  });

  it('caps results and flags truncation', async () => {
    const result = await runTool(listSortCodesTool, client(), authContext(['b1', 'b2']), {
      limit: 2,
    });
    const structured = result.structuredContent as {
      sortCodes: unknown[];
      totalCount: number;
      truncated: boolean;
      continuation: { reason: string };
    };

    expect(structured.sortCodes).toHaveLength(2);
    expect(structured.totalCount).toBe(4);
    expect(structured.truncated).toBe(true);
    expect(structured.continuation.reason).toBe('result_cap');
  });

  it('enforces business scope (denies a caller with no memberships)', async () => {
    const result = await runTool(listSortCodesTool, client(), authContext([]), {});
    expect(result.isError).toBe(true);
    expect((result.structuredContent as { code: string }).code).toBe('AUTHORIZATION_ERROR');
  });

  it('rejects unknown input fields', async () => {
    const result = await runTool(listSortCodesTool, client(), authContext(['b1']), { bogus: 1 });
    expect(result.isError).toBe(true);
    expect((result.structuredContent as { code: string }).code).toBe('VALIDATION_ERROR');
  });
});

describe('listBusinessesTool', () => {
  const client = () =>
    clientReturning({
      allBusinesses: {
        nodes: [
          {
            id: '3',
            name: 'Zebra',
            ownerId: 'o1',
            isActive: true,
            isClient: true,
            taxCategory: { id: 'tc1', name: 'Income' },
          },
          // No `isClient`/`taxCategory` keys at all: stands in for a node that
          // did not resolve to LtdFinancialEntity, which the row mapper must
          // read as `false`/`null` rather than `undefined`.
          { id: '1', name: 'apple', ownerId: 'o1', isActive: false },
          // Resolved to LtdFinancialEntity but with no tax category matched —
          // the common case for auto-generated businesses.
          {
            id: '2',
            name: 'Banana',
            ownerId: 'o1',
            isActive: true,
            isClient: false,
            taxCategory: null,
          },
        ],
      },
    });

  it('returns businesses sorted by name (case-insensitive), then id', async () => {
    const result = await runTool(listBusinessesTool, client(), authContext(['b1']), {});
    const names = (
      result.structuredContent as { businesses: Array<{ name: string }> }
    ).businesses.map(b => b.name);
    expect(names).toEqual(['apple', 'Banana', 'Zebra']);
  });

  it('filters by nameContains (case-insensitive)', async () => {
    const result = await runTool(listBusinessesTool, client(), authContext(['b1']), {
      nameContains: 'an',
    });
    const structured = result.structuredContent as {
      businesses: Array<{ name: string }>;
      totalCount: number;
    };
    expect(structured.businesses.map(b => b.name)).toEqual(['Banana']);
    expect(structured.totalCount).toBe(1);
  });

  // `activeOnly` used to be applied to the returned page, so pages came back
  // short and the counts included inactive rows. It is now an upstream predicate
  // like `isClient`, applied before paging.
  it('forwards activeOnly upstream as filters.isActive rather than filtering the page locally', async () => {
    let sentInit: RequestInit | undefined;
    const capturing = clientReturning(
      { allBusinesses: { nodes: [{ id: '1', name: 'apple', ownerId: 'o1', isActive: false }] } },
      init => (sentInit = init),
    );
    const result = await runTool(listBusinessesTool, capturing, authContext(['b1']), {
      activeOnly: true,
    });

    const { variables } = JSON.parse(sentInit!.body as string) as {
      variables: { filters: Record<string, unknown> };
    };
    expect(variables.filters.isActive).toBe(true);
    // Everything upstream returned survives — the handler adds no second pass.
    expect((result.structuredContent as { businesses: unknown[] }).businesses).toHaveLength(1);
  });

  // `activeOnly: false` is "active or not", so it must not become
  // `isActive: false`, which upstream reads as "inactive only".
  it('sends filters.isActive as null when activeOnly is omitted or false', async () => {
    for (const input of [{}, { activeOnly: false }]) {
      let sentInit: RequestInit | undefined;
      const capturing = clientReturning({ allBusinesses: { nodes: [] } }, init => (sentInit = init));
      await runTool(listBusinessesTool, capturing, authContext(['b1']), input);

      const { variables } = JSON.parse(sentInit!.body as string) as {
        variables: { filters: Record<string, unknown> };
      };
      expect(variables.filters.isActive).toBeNull();
    }
  });

  it('forwards the category, sort code, country, year and admin filters upstream', async () => {
    let sentInit: RequestInit | undefined;
    const capturing = clientReturning({ allBusinesses: { nodes: [] } }, init => (sentInit = init));
    await runTool(listBusinessesTool, capturing, authContext(['b1']), {
      isAdmin: false,
      taxCategoryIds: ['tc1', 'tc2'],
      withoutTaxCategory: true,
      sortCodes: [100, 200],
      withoutSortCode: false,
      countries: ['isr', 'USA'],
      usedInYear: 2025,
    });

    const { variables } = JSON.parse(sentInit!.body as string) as {
      variables: { filters: Record<string, unknown> };
    };
    expect(variables.filters).toMatchObject({
      isAdmin: false,
      taxCategoryIds: ['tc1', 'tc2'],
      withoutTaxCategory: true,
      sortCodes: [100, 200],
      withoutSortCode: false,
      // Passed through as given: upstream matches country codes case-insensitively.
      countries: ['isr', 'USA'],
      usedInYear: 2025,
    });
  });

  it('sends omitted and empty list filters as null', async () => {
    let sentInit: RequestInit | undefined;
    const capturing = clientReturning({ allBusinesses: { nodes: [] } }, init => (sentInit = init));
    await runTool(listBusinessesTool, capturing, authContext(['b1']), {
      taxCategoryIds: [],
      sortCodes: [],
      countries: [],
    });

    const { variables } = JSON.parse(sentInit!.body as string) as {
      variables: { filters: Record<string, unknown> };
    };
    expect(variables.filters).toMatchObject({
      isAdmin: null,
      taxCategoryIds: null,
      withoutTaxCategory: null,
      sortCodes: null,
      withoutSortCode: null,
      countries: null,
      usedInYear: null,
    });
  });

  it('rejects a usedInYear that is not a calendar year', async () => {
    for (const usedInYear of [0, 2025.5, 10_000]) {
      const result = await runTool(listBusinessesTool, client(), authContext(['b1']), {
        usedInYear,
      });
      expect(result.isError).toBe(true);
      expect((result.structuredContent as { code: string }).code).toBe('VALIDATION_ERROR');
    }
  });

  it('rejects a country that is not an alpha-3 code', async () => {
    const result = await runTool(listBusinessesTool, client(), authContext(['b1']), {
      countries: ['IL'],
    });
    expect(result.isError).toBe(true);
    expect((result.structuredContent as { code: string }).code).toBe('VALIDATION_ERROR');
  });

  it('forwards nameContains upstream as filters.name', async () => {
    let sentInit: RequestInit | undefined;
    const capturing = clientReturning({ allBusinesses: { nodes: [] } }, init => (sentInit = init));
    await runTool(listBusinessesTool, capturing, authContext(['b1']), { nameContains: 'acme' });

    const { variables } = JSON.parse(sentInit!.body as string) as {
      variables: Record<string, unknown> & { filters: Record<string, unknown> };
    };
    expect(variables.filters.name).toBe('acme');
    // The deprecated top-level arguments are no longer sent.
    expect(variables).not.toHaveProperty('name');
    expect(variables).not.toHaveProperty('isClient');
  });

  it('enforces business scope (denies a caller with no memberships)', async () => {
    const result = await runTool(listBusinessesTool, client(), authContext([]), {});
    expect(result.isError).toBe(true);
    expect((result.structuredContent as { code: string }).code).toBe('AUTHORIZATION_ERROR');
  });

  it('reports isClient per row, defaulting a missing flag to false', async () => {
    const result = await runTool(listBusinessesTool, client(), authContext(['b1']), {});
    const rows = (
      result.structuredContent as { businesses: Array<{ name: string; isClient: boolean }> }
    ).businesses;
    expect(rows.map(b => [b.name, b.isClient])).toEqual([
      ['apple', false],
      ['Banana', false],
      ['Zebra', true],
    ]);
  });

  // The matched tax category is what makes the directory usable for
  // categorization work: without it the model can only see that a business
  // exists, not what its charges book to. `null` must survive as `null` — an
  // unmapped business is a real, actionable answer, not a missing field.
  it('reports the matched taxCategory per row, or null when none is mapped', async () => {
    const result = await runTool(listBusinessesTool, client(), authContext(['b1']), {});
    const rows = (
      result.structuredContent as {
        businesses: Array<{ name: string; taxCategory: { id: string; name: string } | null }>;
      }
    ).businesses;
    expect(rows.map(b => [b.name, b.taxCategory])).toEqual([
      ['apple', null],
      ['Banana', null],
      ['Zebra', { id: 'tc1', name: 'Income' }],
    ]);
  });

  it('selects the business tax category upstream', async () => {
    let sentInit: RequestInit | undefined;
    const capturing = clientReturning({ allBusinesses: { nodes: [] } }, init => (sentInit = init));
    await runTool(listBusinessesTool, capturing, authContext(['b1']), {});
    const { query } = JSON.parse(sentInit!.body as string) as { query: string };
    expect(query).toContain('taxCategory');
  });

  // `isClient` is a real upstream predicate: it must reach
  // the server so paging and counts describe the filtered directory. Filtering
  // the returned page instead would silently answer a narrower question.
  it('forwards isClient upstream rather than filtering the page locally', async () => {
    let sentInit: RequestInit | undefined;
    const capturing = clientReturning(
      { allBusinesses: { nodes: [{ id: '1', name: 'apple', ownerId: 'o1', isActive: true, isClient: true }] } },
      init => (sentInit = init),
    );
    const result = await runTool(listBusinessesTool, capturing, authContext(['b1']), {
      isClient: true,
    });

    const { variables } = JSON.parse(sentInit!.body as string) as {
      variables: { filters: Record<string, unknown> };
    };
    expect(variables.filters.isClient).toBe(true);
    // Everything upstream returned survives — the handler adds no second pass.
    expect((result.structuredContent as { businesses: unknown[] }).businesses).toHaveLength(1);
  });

  it('sends filters.isClient and filters.name as null when omitted, so upstream applies no predicate', async () => {
    let sentInit: RequestInit | undefined;
    const capturing = clientReturning(
      { allBusinesses: { nodes: [] } },
      init => (sentInit = init),
    );
    await runTool(listBusinessesTool, capturing, authContext(['b1']), {});

    const { variables } = JSON.parse(sentInit!.body as string) as {
      variables: { filters: Record<string, unknown> };
    };
    expect(variables.filters.isClient).toBeNull();
    expect(variables.filters.name).toBeNull();
  });

  // `allBusinesses(page:, limit:)` used to be left unset, so the directory was
  // unwalkable past `limit` rows. Pin the forwarding — including the 1-based →
  // 0-based translation, which is the easy half to get wrong.
  it('forwards limit and the 0-based page to allBusinesses', async () => {
    let sentInit: RequestInit | undefined;
    const client = clientReturning(
      {
        allBusinesses: {
          nodes: [{ id: '1', name: 'apple', ownerId: 'o1', isActive: true }],
          pageInfo: { totalPages: 4, totalRecords: 7, currentPage: 1, pageSize: 2 },
        },
      },
      init => (sentInit = init),
    );
    const result = await runTool(listBusinessesTool, client, authContext(['b1']), {
      page: 2,
      limit: 2,
    });

    const variables = (JSON.parse(sentInit!.body as string) as { variables: Record<string, unknown> })
      .variables;
    expect(variables.page).toBe(1);
    expect(variables.limit).toBe(2);
    expect(variables).toHaveProperty('filters');

    // `totalRecords` covers the whole directory, not the page, so the model can
    // tell how much it has not seen; `pagination` is reported 1-based.
    const structured = result.structuredContent as {
      totalCount: number;
      pagination: { page: number; pageSize: number; totalPages: number; hasNextPage: boolean };
    };
    expect(structured.totalCount).toBe(7);
    expect(structured.pagination).toEqual({
      page: 2,
      pageSize: 2,
      totalPages: 4,
      hasNextPage: true,
    });
  });

  it('requests the first upstream page by default', async () => {
    let sentInit: RequestInit | undefined;
    const client = clientReturning(
      { allBusinesses: { nodes: [] } },
      init => (sentInit = init),
    );
    await runTool(listBusinessesTool, client, authContext(['b1']), {});
    const variables = (JSON.parse(sentInit!.body as string) as { variables: Record<string, unknown> })
      .variables;
    expect(variables.page).toBe(0);
  });

  it('tolerates a null allBusinesses payload', async () => {
    const result = await runTool(
      listBusinessesTool,
      clientReturning({ allBusinesses: null }),
      authContext(['b1']),
      {},
    );
    const structured = result.structuredContent as {
      businesses: unknown[];
      totalCount: number;
    };
    expect(structured.businesses).toEqual([]);
    expect(structured.totalCount).toBe(0);
  });
});

describe('lookups — business scoping', () => {
  const TAGS = { allTags: [{ id: '1', name: 'a', namePath: ['a'], ownerId: 'b2' }] };
  const TAX_CATEGORIES = {
    taxCategories: [
      { id: '1', name: 'a', ownerId: 'b2', irsCode: null, isActive: true, sortCode: null },
    ],
  };
  const SORT_CODES = {
    allSortCodes: [{ id: 'b2|910', key: 910, name: 'a', ownerId: 'b2', defaultIrsCode: null }],
  };
  const BUSINESSES = {
    allBusinesses: { nodes: [{ id: '1', name: 'a', ownerId: 'b2', isActive: true }] },
  };

  it.each([
    ['accounter_list_tags', listTagsTool, TAGS, 'tags'],
    ['accounter_list_tax_categories', listTaxCategoriesTool, TAX_CATEGORIES, 'taxCategories'],
    ['accounter_list_sort_codes', listSortCodesTool, SORT_CODES, 'sortCodes'],
    ['accounter_list_businesses', listBusinessesTool, BUSINESSES, 'businesses'],
  ] as const)('%s narrows to a requested subset and reflects it in scope', async (
    _name,
    tool,
    data,
    itemsKey,
  ) => {
    let sentHeaders: Record<string, string> | undefined;
    const client = clientReturning(data, init => {
      sentHeaders = init.headers as Record<string, string>;
    });

    const result = await runTool(tool, client, authContext(['b1', 'b2']), {
      memberBusinessIds: ['b2'],
    });

    expect(result.isError).toBeUndefined();
    // The header is the only way these argument-less queries can be narrowed.
    expect(sentHeaders?.['x-business-scope']).toBe('b2');
    const structured = result.structuredContent as Record<string, unknown> & {
      scope: { memberBusinessIds: string[] };
    };
    expect(structured.scope).toEqual({ memberBusinessIds: ['b2'] });
    // ownerId passes straight through so rows stay attributable.
    expect((structured[itemsKey] as Array<{ ownerId?: string }>)[0]?.ownerId).toBe('b2');
  });

  it.each([
    ['accounter_list_tags', listTagsTool, TAGS],
    ['accounter_list_tax_categories', listTaxCategoriesTool, TAX_CATEGORIES],
    ['accounter_list_sort_codes', listSortCodesTool, SORT_CODES],
    ['accounter_list_businesses', listBusinessesTool, BUSINESSES],
  ] as const)('%s denies ids outside the caller memberships', async (_name, tool, data) => {
    const result = await runTool(tool, clientReturning(data), authContext(['b1']), {
      memberBusinessIds: ['b9'],
    });

    expect(result.isError).toBe(true);
    expect((result.structuredContent as { code: string }).code).toBe('AUTHORIZATION_ERROR');
  });
});
