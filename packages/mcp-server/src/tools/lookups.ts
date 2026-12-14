import { z } from 'zod';
import type {
  McpListBusinessesQuery,
  McpListSortCodesQuery,
  McpListTagsQuery,
  McpListTaxCategoriesQuery,
} from '../gql/index.js';
import { optionalNonEmptyStringArray } from './charge-filters.js';
import { resultEnvelopeDescription, shapeListResult } from './output.js';
import type { ToolDefinition, ToolExecutionContext, ToolResult } from './registry.js';
import { memberBusinessIdsInput, SCOPE_DESCRIPTION_SUFFIX } from './scope-input.js';

/**
 * Tool 2: read-only lookups for tags, tax categories, sort codes, and businesses
 * (spec §8.2).
 *
 * These are reference-data lookups. Input is minimal, output is deterministically
 * sorted (by name, then id — sort codes by their numeric key, see
 * {@link byKeyThenOwner}) and size-capped. A caller must belong to at least one
 * business (scope-gated) to browse them.
 */

export const LIST_TAGS_TOOL_NAME = 'accounter_list_tags';
export const LIST_TAX_CATEGORIES_TOOL_NAME = 'accounter_list_tax_categories';
export const LIST_BUSINESSES_TOOL_NAME = 'accounter_list_businesses';
export const LIST_SORT_CODES_TOOL_NAME = 'accounter_list_sort_codes';

/** Hard cap on returned rows (spec §9.3). */
export const MAX_LOOKUP_RESULTS = 1000;

const nameContains = z
  .string()
  .min(1)
  .max(100)
  .optional()
  .describe('Case-insensitive substring to filter by name.');

const limit = z
  .number()
  .int()
  .positive()
  .max(MAX_LOOKUP_RESULTS)
  .optional()
  .default(MAX_LOOKUP_RESULTS)
  .describe(`Maximum rows to return (capped at ${MAX_LOOKUP_RESULTS}).`);

// Fixed-locale collator so the ordering is deterministic across hosts/runtimes
// rather than depending on the ambient default locale.
const NAME_COLLATOR = new Intl.Collator('en', { sensitivity: 'base' });

/** Stable order: by name (case-insensitive, fixed-locale), tie-broken by id. */
function byNameThenId(a: { name: string; id: string }, b: { name: string; id: string }): number {
  return NAME_COLLATOR.compare(a.name, b.name) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

function filterSortCap<T extends { name: string; id: string }>(
  rows: T[],
  search: string | undefined,
  max: number,
): { rows: T[]; total: number } {
  const needle = search?.toLowerCase();
  const filtered = needle ? rows.filter(row => row.name.toLowerCase().includes(needle)) : rows;
  const sorted = [...filtered].sort(byNameThenId);
  // `total` is the full match count; the byte-guard/continuation is applied by
  // shapeListResult against this total.
  return { rows: sorted.slice(0, max), total: filtered.length };
}

// ---------------------------------------------------------------------------
// Tags
// ---------------------------------------------------------------------------

const listTagsInput = z.object({ memberBusinessIds: memberBusinessIdsInput, nameContains, limit });
type ListTagsInput = z.infer<typeof listTagsInput>;

const LIST_TAGS_QUERY = /* GraphQL */ `
  query McpListTags {
    allTags {
      id
      name
      namePath
      ownerId
    }
  }
`;

async function listTagsHandler(
  input: ListTagsInput,
  context: ToolExecutionContext,
): Promise<ToolResult> {
  const data = await context.client.query<McpListTagsQuery>(
    { query: LIST_TAGS_QUERY },
    context.upstream,
  );

  const { rows, total } = filterSortCap(data.allTags, input.nameContains, input.limit);
  const tags = rows.map(tag => ({
    id: tag.id,
    name: tag.name,
    ownerId: tag.ownerId,
    namePath: tag.namePath ?? [tag.name],
  }));

  return shapeListResult({
    items: tags,
    itemsKey: 'tags',
    total,
    extra: { scope: { memberBusinessIds: context.readScope.memberBusinessIds } },
    summarize: (_shown, count, truncated) =>
      `Found ${count} ${count === 1 ? 'tag' : 'tags'}${truncated ? ' (truncated)' : ''}.`,
  });
}

export const listTagsTool: ToolDefinition<typeof listTagsInput> = {
  name: LIST_TAGS_TOOL_NAME,
  description:
    "List the tags available for categorizing charges, optionally filtered by name. Each row is `{ id, name, ownerId, namePath }`, where `namePath` is the tag's ancestry for nested tags. " +
    resultEnvelopeDescription('tags') +
    ' ' +
    SCOPE_DESCRIPTION_SUFFIX,
  inputSchema: listTagsInput,
  policy: { requiresBusinessScope: true, dataClassification: 'business' },
  handler: listTagsHandler,
};

// ---------------------------------------------------------------------------
// Tax categories
// ---------------------------------------------------------------------------

const listTaxCategoriesInput = z.object({
  memberBusinessIds: memberBusinessIdsInput,
  nameContains,
  activeOnly: z.boolean().optional().default(false).describe('Return only active tax categories.'),
  limit,
});
type ListTaxCategoriesInput = z.infer<typeof listTaxCategoriesInput>;

const LIST_TAX_CATEGORIES_QUERY = /* GraphQL */ `
  query McpListTaxCategories {
    taxCategories {
      id
      name
      ownerId
      irsCode
      isActive
      sortCode {
        key
        name
      }
    }
  }
`;

async function listTaxCategoriesHandler(
  input: ListTaxCategoriesInput,
  context: ToolExecutionContext,
): Promise<ToolResult> {
  const data = await context.client.query<McpListTaxCategoriesQuery>(
    { query: LIST_TAX_CATEGORIES_QUERY },
    context.upstream,
  );

  const activeFiltered = input.activeOnly
    ? data.taxCategories.filter(category => category.isActive)
    : data.taxCategories;
  // `rows` are already `RawTaxCategory` with exactly the fields we expose.
  const { rows: taxCategories, total } = filterSortCap(
    activeFiltered,
    input.nameContains,
    input.limit,
  );

  return shapeListResult({
    items: taxCategories,
    itemsKey: 'taxCategories',
    total,
    extra: { scope: { memberBusinessIds: context.readScope.memberBusinessIds } },
    summarize: (_shown, count, truncated) =>
      `Found ${count} tax ${count === 1 ? 'category' : 'categories'}${
        truncated ? ' (truncated)' : ''
      }.`,
  });
}

export const listTaxCategoriesTool: ToolDefinition<typeof listTaxCategoriesInput> = {
  name: LIST_TAX_CATEGORIES_TOOL_NAME,
  description:
    'List tax categories, optionally filtered by name or active status. Each row is `{ id, name, ownerId, irsCode, isActive, sortCode }`. ' +
    resultEnvelopeDescription('taxCategories') +
    ' ' +
    SCOPE_DESCRIPTION_SUFFIX,
  inputSchema: listTaxCategoriesInput,
  policy: { requiresBusinessScope: true, dataClassification: 'business' },
  handler: listTaxCategoriesHandler,
};

// ---------------------------------------------------------------------------
// Sort codes
// ---------------------------------------------------------------------------

/**
 * The chart-of-accounts grouping (kod miyun) every financial report buckets by.
 *
 * This is the missing half of the tax-category lookup. A tax category already
 * carries its `sortCode` as `{ key, name }`, so a model could read the grouping
 * off a row it happened to have — but nothing enumerated the groupings
 * themselves, so "show me the profit and loss by sort code" had no way to learn
 * which buckets exist, which are revenue and which are expense, or that a code
 * seen on one row has a name at all. The glossary already tells the model the
 * sort code is the grouping key for report-shaped questions; this is the tool
 * that makes acting on that possible.
 *
 * `defaultIrsCode` comes along because it is the only place it is defined: a
 * financial entity's own `irsCode` overrides it, and without the default the
 * model cannot tell an entity that was deliberately overridden from one simply
 * inheriting its group's code.
 */

/** Upper bound on `keys` entries, matching the other id-filter caps. */
export const MAX_SORT_CODE_KEY_FILTERS = 50;

const listSortCodesInput = z.object({
  memberBusinessIds: memberBusinessIdsInput,
  nameContains,
  keys: z
    .array(z.number().int())
    .max(MAX_SORT_CODE_KEY_FILTERS)
    .optional()
    .describe(
      'Only these sort codes, by numeric `key` — the value a tax category reports as ' +
        '`sortCode.key`. Use it to resolve codes already seen on other rows; omit it to browse ' +
        'every group.',
    ),
  limit,
});
type ListSortCodesInput = z.infer<typeof listSortCodesInput>;

// Upstream also offers `allSortCodesByBusiness(ownerId:)`, deliberately not used
// here: it takes exactly one owner, so honoring a multi-membership scope would
// mean one aliased query per owner for a table that is tens of rows per business
// — the same reasoning that keeps `allClients` unfiltered upstream. The owner
// narrowing happens below instead, where it doubles as the defense-in-depth
// filter the other scoped tools apply.
const LIST_SORT_CODES_QUERY = /* GraphQL */ `
  query McpListSortCodes {
    allSortCodes {
      id
      key
      name
      ownerId
      defaultIrsCode
    }
  }
`;

/** A sort code as this tool returns it. */
interface NormalizedSortCode {
  id: string;
  /** The numeric chart-of-accounts code. Unique per owner, not globally. */
  key: number;
  /** Null for a code that was created with no name yet — a real state upstream. */
  name: string | null;
  ownerId: string;
  /** IRS code inherited by entities in this group unless they override it. */
  defaultIrsCode: number | null;
}

/**
 * Stable order: by numeric `key` ascending, tie-broken by `ownerId`.
 *
 * Deliberately not the name-then-id order the other lookups use. A sort code IS
 * its number — accountants read a chart of accounts in code order, ranges of
 * codes are what reports group by, and the name is nullable, so sorting by it
 * would scatter the ranges and bunch the unnamed rows together at one end.
 * `(key, ownerId)` is also the upstream uniqueness constraint, so the tie-break
 * makes the order total rather than merely stable-ish across owners.
 */
function byKeyThenOwner(a: NormalizedSortCode, b: NormalizedSortCode): number {
  return a.key - b.key || (a.ownerId < b.ownerId ? -1 : a.ownerId > b.ownerId ? 1 : 0);
}

async function listSortCodesHandler(
  input: ListSortCodesInput,
  context: ToolExecutionContext,
): Promise<ToolResult> {
  const data = await context.client.query<McpListSortCodesQuery>(
    { query: LIST_SORT_CODES_QUERY },
    context.upstream,
  );

  // Defense-in-depth owner filter on top of RLS, matching `accounter_list_clients`:
  // a second barrier that would catch an upstream scoping regression, which an
  // upstream filter argument — running in the same server on the same connection
  // — could not.
  const scopeIds = new Set(context.readScope.memberBusinessIds);
  const requestedKeys = input.keys?.length ? new Set(input.keys) : null;
  const needle = input.nameContains?.toLowerCase();

  const matched = (data.allSortCodes ?? [])
    .filter(sortCode => scopeIds.has(sortCode.ownerId))
    .filter(sortCode => requestedKeys === null || requestedKeys.has(sortCode.key))
    // An unnamed sort code cannot match a name search — it is excluded rather
    // than treated as an empty string, which would match every needle-free call
    // only to vanish the moment one was given.
    .filter(
      sortCode => needle === undefined || (sortCode.name?.toLowerCase().includes(needle) ?? false),
    )
    .map((sortCode): NormalizedSortCode => ({
      id: sortCode.id,
      key: sortCode.key,
      name: sortCode.name ?? null,
      ownerId: sortCode.ownerId,
      defaultIrsCode: sortCode.defaultIrsCode ?? null,
    }))
    .sort(byKeyThenOwner);

  // `total` counts every match, so `truncated` and the continuation hint
  // describe the cap rather than the page.
  const total = matched.length;

  return shapeListResult({
    items: matched.slice(0, input.limit),
    itemsKey: 'sortCodes',
    total,
    extra: { scope: { memberBusinessIds: context.readScope.memberBusinessIds } },
    summarize: (shown, count, truncated) =>
      count === 0
        ? 'No sort codes matched the given filters.'
        : `Found ${count} sort ${count === 1 ? 'code' : 'codes'}${
            truncated ? `; showing ${shown}` : ''
          }.`,
  });
}

export const listSortCodesTool: ToolDefinition<typeof listSortCodesInput> = {
  name: LIST_SORT_CODES_TOOL_NAME,
  description:
    'List the chart-of-accounts sort codes (kod miyun) — the numeric groupings every financial ' +
    'report buckets by, such as revenue, cost of sales, research and development, or financial ' +
    'expenses. Each row is `{ id, key, name, ownerId, defaultIrsCode }`, ordered by `key`, where ' +
    '`key` is the number a tax category reports as `sortCode.key` and `defaultIrsCode` is the IRS ' +
    'code entities in the group inherit unless they override it with their own. `name` is `null` ' +
    'for a code created without one. This is the grouping key for profit-and-loss shaped questions ' +
    '— group by sort code rather than by entity name — and pairs with ' +
    '`accounter_list_tax_categories` to see which accounts fall in each group. Read-only. ' +
    resultEnvelopeDescription('sortCodes') +
    ' ' +
    SCOPE_DESCRIPTION_SUFFIX,
  inputSchema: listSortCodesInput,
  policy: { requiresBusinessScope: true, dataClassification: 'business' },
  handler: listSortCodesHandler,
};

// ---------------------------------------------------------------------------
// Businesses (full directory)
// ---------------------------------------------------------------------------

/** Upper bound on each list-valued directory filter, matching the other id-filter caps. */
export const MAX_BUSINESS_FILTER_VALUES = 50;

/**
 * `BusinessFilter` fields this tool exposes under a different input name. The
 * schema-contract suite checks every other `BusinessFilter` field is exposed
 * as-is, so a field added upstream fails the suite instead of going unreachable.
 */
export const LIST_BUSINESSES_FILTER_ALIASES = {
  name: 'nameContains',
  isActive: 'activeOnly',
} as const;

export const listBusinessesInput = z.object({
  memberBusinessIds: memberBusinessIdsInput,
  nameContains,
  activeOnly: z
    .boolean()
    .optional()
    .default(false)
    .describe(
      'Return only active businesses. Applied upstream before paging, so `pagination` and ' +
        '`totalCount` count active businesses only.',
    ),
  isClient: z
    .boolean()
    .optional()
    .describe(
      'Return only businesses that are clients (true), or only those that are not (false). Omit ' +
        'for both. Applied upstream before paging, so `pagination` and `totalCount` describe the ' +
        'filtered directory and no page comes back short on account of it. To enumerate clients ' +
        '*with* their emails and integrations, use `accounter_list_clients` instead of paging this ' +
        'directory.',
    ),
  isAdmin: z
    .boolean()
    .optional()
    .describe(
      'Return only admin businesses — the businesses an owner manages in Accounter, as opposed to ' +
        'counterparties — (true), or only non-admin ones (false). Omit for both.',
    ),
  taxCategoryIds: optionalNonEmptyStringArray(MAX_BUSINESS_FILTER_VALUES)
    .optional()
    .describe(
      'Return only businesses matched to one of these tax categories (ids from ' +
        '`accounter_list_tax_categories`). OR-ed with `withoutTaxCategory`.',
    ),
  withoutTaxCategory: z
    .boolean()
    .optional()
    .describe(
      'true: also return businesses with no tax category mapped — on its own, only those. OR-ed ' +
        'with `taxCategoryIds`. Use it to find businesses that still need categorizing.',
    ),
  sortCodes: z
    .preprocess(
      value => (Array.isArray(value) && value.length === 0 ? undefined : value),
      z.array(z.number().int()).min(1).max(MAX_BUSINESS_FILTER_VALUES).optional(),
    )
    .optional()
    .describe(
      'Return only businesses under one of these sort codes, by numeric `key` (see ' +
        '`accounter_list_sort_codes`). OR-ed with `withoutSortCode`.',
    ),
  withoutSortCode: z
    .boolean()
    .optional()
    .describe(
      'true: also return businesses with no sort code — on its own, only those. OR-ed with ' +
        '`sortCodes`.',
    ),
  countries: z
    .preprocess(
      value => (Array.isArray(value) && value.length === 0 ? undefined : value),
      z
        .array(z.string().regex(/^[A-Za-z]{3}$/, 'must be an ISO 3166-1 alpha-3 country code'))
        .min(1)
        .max(MAX_BUSINESS_FILTER_VALUES)
        .optional(),
    )
    .optional()
    .describe(
      'Return only businesses located in one of these countries, as ISO 3166-1 alpha-3 codes ' +
        '(e.g. `ISR`, `USA`), in any case.',
    ),
  usedInYear: z
    .number()
    .int()
    .min(1)
    .max(9999)
    .optional()
    .describe(
      'Return only businesses used in this calendar year: a debit or credit entity of a ledger ' +
        'record whose invoice date falls in the year, as the yearly reports count it.',
    ),
  limit,
  // `allBusinesses(page:)` is the third upstream argument, and pinning it to the
  // first page made the directory unwalkable past `limit` rows with no way to
  // tell — the same gap the charge tools had. Exposed 1-based here (upstream is
  // 0-based) so it matches `page` on every other tool.
  page: z
    .number()
    .int()
    .positive()
    .optional()
    .default(1)
    .describe(
      '1-based page of the directory, each `limit` rows long. Upstream pages a name-ordered ' +
        'directory after applying every filter, with a broad `nameContains` match (which also ' +
        'matches Hebrew names); only the stricter English-name `nameContains` check runs within ' +
        'the page, so a page can come back short when it drops rows. Read ' +
        '`pagination.totalPages` to walk it.',
    ),
});
type ListBusinessesInput = z.infer<typeof listBusinessesInput>;

// Every filter is forwarded in the upstream `allBusinesses(filters:)` input,
// which the server applies in SQL ahead of the count and the page slice, rather
// than shipping the whole businesses table on every call. All but the name match
// are exact there, so the handler does not re-check them. The client-side `filterSortCap` below still runs: upstream
// matches Hebrew names too, so it re-applies the stricter English-name predicate
// and owns the deterministic sort + size cap that all the lookups share.
//
// That local pass shapes the *returned rows* only. `totalCount` and `pagination`
// come from upstream `pageInfo`, which counts the filtered directory under the
// broader upstream name match — so it can exceed the rows on this page, both
// because later pages exist and because the English-name predicate dropped rows
// from this one. That is the intended reading: the counts describe what upstream
// holds, `returnedCount` describes what came back.
const LIST_BUSINESSES_QUERY = /* GraphQL */ `
  query McpListBusinesses($page: Int, $limit: Int, $filters: BusinessFilter) {
    allBusinesses(page: $page, limit: $limit, filters: $filters) {
      nodes {
        id
        name
        ownerId
        isActive
        # isClient hangs off LtdFinancialEntity, not off the Business interface
        # that allBusinesses is typed to, so it needs a fragment. The branch is a
        # formality rather than a real choice: Business.__resolveType returns
        # 'LtdFinancialEntity' unconditionally, so this matches every node.
        # schema-contract.test.ts pins both halves of that assumption.
        ... on LtdFinancialEntity {
          isClient
          # The tax category the business's charges are booked to. Null is a
          # real answer here — a business with no mapping yet — and the model
          # needs it to tell "not categorized" from "categorized as X" without
          # a second round-trip through accounter_list_tax_categories.
          taxCategory {
            id
            name
          }
        }
      }
      pageInfo {
        totalPages
        totalRecords
        currentPage
        pageSize
      }
    }
  }
`;

/** One row of the upstream business directory, as the generated query types it. */
type RawBusinessNode = NonNullable<McpListBusinessesQuery['allBusinesses']>['nodes'][number];

/**
 * Read `isClient` off a directory row.
 *
 * The generated node type is a union — `isClient` is selected through an inline
 * fragment, so only the `LtdFinancialEntity` arm carries it. Every node takes
 * that arm at runtime (see the query comment), but the compiler cannot know
 * that, so narrow structurally. The `false` fallback is unreachable in practice
 * and deliberately not an error: a business that somehow resolved to another
 * type is not a client.
 */
function rawBusinessIsClient(business: RawBusinessNode): boolean {
  return 'isClient' in business && business.isClient;
}

/** The `{ id, name }` pair the directory reports for a matched tax category. */
interface BusinessTaxCategory {
  id: string;
  name: string;
}

/**
 * Read the matched tax category off a directory row.
 *
 * Narrowed structurally for the same reason as `rawBusinessIsClient`: the field
 * is selected through the `LtdFinancialEntity` inline fragment, so the compiler
 * sees it on only one arm of the union. `null` covers both "not an
 * LtdFinancialEntity" (unreachable in practice) and the genuine case of a
 * business with no tax category mapped yet — the two are the same answer to the
 * caller: nothing to book against.
 */
function rawBusinessTaxCategory(business: RawBusinessNode): BusinessTaxCategory | null {
  if (!('taxCategory' in business)) return null;
  const taxCategory = business.taxCategory;
  return taxCategory ? { id: taxCategory.id, name: taxCategory.name } : null;
}

async function listBusinessesHandler(
  input: ListBusinessesInput,
  context: ToolExecutionContext,
): Promise<ToolResult> {
  const data = await context.client.query<McpListBusinessesQuery>(
    {
      query: LIST_BUSINESSES_QUERY,
      variables: {
        // Upstream slices `[page * limit, (page + 1) * limit]`, so it is 0-based.
        page: input.page - 1,
        limit: input.limit,
        // Null rather than undefined for every field: an omitted filter must reach
        // upstream as "no predicate", and `null` is what the SQL tests for.
        // `activeOnly: false` means "active or not", never "inactive only".
        filters: {
          name: input.nameContains ?? null,
          isClient: input.isClient ?? null,
          isActive: input.activeOnly ? true : null,
          isAdmin: input.isAdmin ?? null,
          taxCategoryIds: input.taxCategoryIds ?? null,
          withoutTaxCategory: input.withoutTaxCategory ?? null,
          sortCodes: input.sortCodes ?? null,
          withoutSortCode: input.withoutSortCode ?? null,
          countries: input.countries ?? null,
          usedInYear: input.usedInYear ?? null,
        },
      },
    },
    context.upstream,
  );

  const allBusinesses = data.allBusinesses?.nodes ?? [];
  const { rows, total } = filterSortCap(allBusinesses, input.nameContains, input.limit);
  const businesses = rows.map(business => ({
    id: business.id,
    name: business.name,
    ownerId: business.ownerId,
    isActive: business.isActive,
    isClient: rawBusinessIsClient(business),
    taxCategory: rawBusinessTaxCategory(business),
  }));

  // `totalRecords` counts upstream's whole filtered directory rather than this
  // page, so report it as the total and let `pagination` say where in that
  // directory we are; `total` from the local pass is the fallback for an upstream
  // that returns no `pageInfo`. The upstream count is deliberately *not* narrowed
  // by the local English-name filtering — it would then describe neither the page
  // nor the directory. `shapeListResult` clamps it up to the
  // rows on hand, so `totalCount` can never read below `returnedCount`.
  const pageInfo = data.allBusinesses?.pageInfo;
  const totalPages = pageInfo?.totalPages ?? 1;
  const pagination = {
    // Reported from the request: upstream echoes `currentPage` as the 0-based
    // index it was given, which would read as an off-by-one page number here.
    page: input.page,
    pageSize: input.limit,
    totalPages,
    hasNextPage: input.page < totalPages,
  };

  return shapeListResult({
    items: businesses,
    itemsKey: 'businesses',
    total: pageInfo?.totalRecords ?? total,
    extra: { pagination, scope: { memberBusinessIds: context.readScope.memberBusinessIds } },
    summarize: (shown, count, truncated) =>
      `Found ${count} ${count === 1 ? 'business' : 'businesses'}; showing ${shown} on page ${
        pagination.page
      } of ${pagination.totalPages}${truncated ? ' (truncated)' : ''}.`,
  });
}

// A dedicated scope clause rather than the shared `SCOPE_DESCRIPTION_SUFFIX`:
// this tool is the full directory, so "omitting `memberBusinessIds` covers every
// business you belong to" (the shared wording, written for the owner-scoped
// tags/tax-category lookups) would be wrong here. It still teaches the same
// convention — optional narrowing, `ownerId`-tagged rows, echoed scope, and the
// same discovery entry point.
const DIRECTORY_SCOPE_DESCRIPTION_SUFFIX =
  'Scope: omitting `memberBusinessIds` returns the whole directory visible to you; passing them ' +
  'narrows to businesses owned by those memberships. Rows are tagged with `ownerId` and the response ' +
  'echoes the effective `scope.memberBusinessIds`. If you belong to more than one business, call ' +
  '`accounter_list_business_memberships` first to discover ids.';

export const listBusinessesTool: ToolDefinition<typeof listBusinessesInput> = {
  name: LIST_BUSINESSES_TOOL_NAME,
  description:
    'List the full business directory — every business visible to you, not just the ones you are a member of — optionally filtered by name, active, client or admin status, tax category, sort code, country, or ledger use in a given year (each applied before paging), with `limit`/`page` pagination over the name-ordered directory. Each row is `{ id, name, ownerId, isActive, isClient, taxCategory }`, where `taxCategory` is the `{ id, name }` of the tax category the business is matched to, or `null` when no tax category is mapped to it. For your own memberships and roles use `accounter_list_business_memberships`; for client emails and integrations use `accounter_list_clients`, whose ids are these same business ids. Read-only. ' +
    resultEnvelopeDescription('businesses') +
    ' ' +
    DIRECTORY_SCOPE_DESCRIPTION_SUFFIX,
  inputSchema: listBusinessesInput,
  policy: { requiresBusinessScope: true, dataClassification: 'business' },
  handler: listBusinessesHandler,
};
