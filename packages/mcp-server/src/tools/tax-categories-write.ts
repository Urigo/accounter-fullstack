import { z } from 'zod';
import { ToolInputError } from '../errors/taxonomy.js';
import type { McpCreateTaxCategoryMutation, McpTaxCategoriesForCreateQuery } from '../gql/index.js';
import { shapeWriteResult, writeResultDescription } from './output.js';
import type {
  ToolDefinition,
  ToolExecutionContext,
  ToolObservation,
  ToolResult,
} from './registry.js';
import { WRITE_SCOPE_DESCRIPTION_SUFFIX, writeTargetBusinessIdInput } from './scope-input.js';

/**
 * Write tool: create a tax category — the ledger account charges, businesses and financial
 * accounts are booked to.
 *
 * Setting up a new financial account (a bank, a payment platform) needs a tax category per
 * currency before the account itself can be created, and until now that meant the Tax
 * Categories page in the UI. The input mirrors upstream `InsertTaxCategoryInput` field for
 * field: the page's fields plus `hashavshevetName`, which the page's form leaves out.
 *
 * Facts read off `insertTaxCategory` that shape it:
 *
 * - The owner is the business the request is scoped to (the write target), not an input.
 * - With a `sortCode` and no `irsCode`, the category stores no IRS code and follows the sort
 *   code's default (the reports fall back to it); `irsCode` is only for an override.
 * - `isActive` defaults to true, `taxExcluded` and `revalueAtYearEnd` to false.
 * - It is not transactional: the financial entity is inserted first and the tax-category row
 *   second, and a failure on the second leaves the first behind. Upstream does not refuse a
 *   name the owner already has, so the tool reads the owner's tax categories first and refuses
 *   an exact (case-insensitive) match: a retry after an error cannot create a second one.
 */

export const CREATE_TAX_CATEGORY_TOOL_NAME = 'accounter_create_tax_category';

const createTaxCategoryInput = z.object({
  memberBusinessId: writeTargetBusinessIdInput,
  name: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .describe(
      'The tax category name, e.g. "Poalim 123456 USD" for a bank account’s USD balance. The ' +
        'tool refuses a name the business already has (case-insensitive) and returns the ' +
        'existing id instead.',
    ),
  sortCode: z
    .number()
    .int()
    .optional()
    .describe(
      'Sort-code key the tax category is grouped under (resolve with accounter_list_sort_codes; ' +
        'e.g. the banks’ sort code for a bank account). When given without irsCode, the ' +
        'category follows the sort code’s default IRS code.',
    ),
  irsCode: z
    .number()
    .int()
    .optional()
    .describe(
      'IRS code (Israeli tax authority), overriding the sort code’s default. Leave it out ' +
        'unless the category differs from its sort code’s default.',
    ),
  hashavshevetName: z
    .string()
    .min(1)
    .max(200)
    .optional()
    .describe('The account code in the accountant’s Hashavshevet export, when they use one.'),
  taxExcluded: z
    .boolean()
    .optional()
    .describe(
      'True to exclude ledger records of this category from tax calculations. Defaults to false.',
    ),
  revalueAtYearEnd: z
    .boolean()
    .optional()
    .describe(
      'True to have the year-end exchange revaluation charge revalue this category’s ' +
        'foreign-currency balance, as it does the financial accounts’ tax categories (for ' +
        'credits or deposits held with a supplier in foreign currency). Defaults to false.',
    ),
  isActive: z.boolean().optional().describe('Defaults to true.'),
});
type CreateTaxCategoryInput = z.infer<typeof createTaxCategoryInput>;

const TAX_CATEGORIES_FOR_CREATE_QUERY = /* GraphQL */ `
  query McpTaxCategoriesForCreate {
    taxCategories {
      id
      name
      ownerId
    }
  }
`;

const CREATE_TAX_CATEGORY_MUTATION = /* GraphQL */ `
  mutation McpCreateTaxCategory($fields: InsertTaxCategoryInput!) {
    insertTaxCategory(fields: $fields) {
      id
      name
      ownerId
      irsCode
      isActive
      taxExcluded
      sortCode {
        key
        name
      }
    }
  }
`;

/** The upstream `fields` object: only what the caller passed. */
function taxCategoryFieldsOf(input: CreateTaxCategoryInput): Record<string, unknown> {
  const fields: Record<string, unknown> = { name: input.name };
  for (const key of [
    'sortCode',
    'irsCode',
    'hashavshevetName',
    'taxExcluded',
    'revalueAtYearEnd',
    'isActive',
  ] as const) {
    if (input[key] !== undefined) fields[key] = input[key];
  }
  return fields;
}

async function createTaxCategoryHandler(
  input: CreateTaxCategoryInput,
  context: ToolExecutionContext,
): Promise<ToolResult> {
  // A write targets exactly one business, and that is the scope the executor resolved.
  const owners = new Set(context.readScope.memberBusinessIds);
  const existingCategories = await context.client.query<McpTaxCategoriesForCreateQuery>(
    { query: TAX_CATEGORIES_FOR_CREATE_QUERY },
    context.upstream,
  );
  const wanted = input.name.toLowerCase();
  const existing = existingCategories.taxCategories.find(
    category =>
      (!category.ownerId || owners.has(category.ownerId)) &&
      category.name.trim().toLowerCase() === wanted,
  );
  if (existing) {
    throw new ToolInputError(`A tax category named "${existing.name}" already exists`, [
      { path: 'name', message: `use the existing tax category ${existing.id}` },
    ]);
  }

  const fields = taxCategoryFieldsOf(input);
  const data = await context.client.mutate<McpCreateTaxCategoryMutation>(
    { query: CREATE_TAX_CATEGORY_MUTATION, variables: { fields } },
    context.upstream,
  );

  const created = data.insertTaxCategory;
  const taxCategory = {
    id: created.id,
    name: created.name,
    ownerId: created.ownerId ?? null,
    irsCode: created.irsCode ?? null,
    isActive: created.isActive,
    taxExcluded: created.taxExcluded,
    sortCode: created.sortCode ? { key: created.sortCode.key, name: created.sortCode.name } : null,
  };

  return shapeWriteResult({
    action: 'create_tax_category',
    outcome: {
      taxCategoryId: taxCategory.id,
      setFields: Object.keys(fields),
      scope: { memberBusinessIds: context.readScope.memberBusinessIds },
    },
    items: { key: 'taxCategories', values: [taxCategory] },
    summary: `Created tax category "${taxCategory.name}" (${taxCategory.id}).`,
  });
}

function observe(input: CreateTaxCategoryInput): ToolObservation {
  return {
    fields: {
      setFieldCount: Object.keys(taxCategoryFieldsOf(input)).length,
      hasSortCode: input.sortCode !== undefined,
    },
  };
}

export const createTaxCategoryTool: ToolDefinition<typeof createTaxCategoryInput> = {
  name: CREATE_TAX_CATEGORY_TOOL_NAME,
  description:
    'Create a tax category: the ledger account that charges, businesses and financial accounts ' +
    'are booked to. A new financial account needs one per currency before ' +
    '`accounter_create_financial_account` can be called. Takes a `name` plus the optional ' +
    'fields the Tax Categories page offers — `sortCode`, `irsCode`, `taxExcluded` (default ' +
    'false), `revalueAtYearEnd` (default false), `isActive` (default true) — and ' +
    '`hashavshevetName`. With a `sortCode` and no ' +
    '`irsCode`, the category follows the sort code’s default IRS code (its `irsCode` stays ' +
    'null). A name the business already ' +
    'has is refused with the existing id, so a retry cannot create a duplicate. If upstream ' +
    'reports an error, look the name up with `accounter_list_tax_categories` before calling ' +
    'again: the upstream insert is not atomic and a partial record may exist. The echo under ' +
    '`taxCategories` is the new category as `{ id, name, ownerId, irsCode, isActive, ' +
    'taxExcluded, sortCode }`, its id also reported as `taxCategoryId` alongside `setFields`. ' +
    writeResultDescription('taxCategories') +
    ' ' +
    WRITE_SCOPE_DESCRIPTION_SUFFIX,
  inputSchema: createTaxCategoryInput,
  policy: {
    requiredRoles: ['business_owner', 'accountant'],
    requiresBusinessScope: true,
    dataClassification: 'business',
    mutating: true,
  },
  handler: createTaxCategoryHandler,
  observe,
};
