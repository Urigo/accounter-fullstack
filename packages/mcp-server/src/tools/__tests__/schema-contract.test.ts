import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  ACCOUNTANT_STATUSES,
  CHARGE_SORT_FIELDS,
  CHARGE_TYPES,
  chargeFiltersInput,
  MISSING_CHARGE_INFO,
  UNSUPPORTED_UPSTREAM_CHARGE_FILTER_FIELDS,
} from '../charge-filters.js';
import { SEARCH_CHARGES_FILTER_ALIASES, searchChargesTool } from '../charges.js';
import {
  DOCUMENT_TYPES,
  DOCUMENTS_FILTER_ALIASES,
  documentsFiltersInput,
} from '../document-details.js';
import { KNOWN_CHARGE_TYPENAMES } from '../entity-shapes.js';
import { LIST_BUSINESSES_FILTER_ALIASES, listBusinessesInput } from '../lookups.js';
import { BILLING_CYCLES, PRODUCTS, SUBSCRIPTION_PLANS } from '../contracts-write.js';
import {
  ADMIN_CONTEXT_OMITTED_FIELDS,
  adminContextOutputField,
  UPDATE_ADMIN_CONTEXT_MUTATION,
  updateAdminContextTool,
} from '../admin-context-write.js';
import {
  createFinancialAccountTool,
  FINANCIAL_ACCOUNT_TYPES,
  PRIVATE_OR_BUSINESS_TYPES,
} from '../financial-accounts-write.js';
import {
  createMiscExpenseTool,
  UPDATE_MISC_EXPENSE_FIELD_ALIASES,
  updateMiscExpenseTool,
} from '../misc-expenses-write.js';
import { createTaxCategoryTool } from '../tax-categories-write.js';
import { transactionFiltersInput } from '../transaction-details.js';

/**
 * Phase 1 (`Tag.ownerId`) has no server-side unit test — the tags module has no
 * suite — so it is covered by typecheck + codegen. This pins the one field the
 * MCP tools actually depend on: `accounter_list_tags` selects `ownerId`, and if
 * the field were dropped upstream the failure would surface only at runtime as
 * a sanitized UPSTREAM_ERROR that does not name the field.
 */

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../..');
const SCHEMA_PATH = resolve(REPO_ROOT, 'schema.graphql');

/**
 * `schema.graphql` is generated and git-ignored, so a fresh checkout has none
 * until `yarn generate:graphql` runs. Read it lazily — inside the test rather
 * than at collection time — and fail with the command to run; otherwise this
 * surfaces as a bare `ENOENT` while collecting, which says nothing about the fix
 * and takes the whole file's tests down with it.
 *
 * Deliberately a failure rather than a skip: skipping would leave the contract
 * unchecked in exactly the situation where codegen has not run, so the guard
 * would be absent precisely when it is most likely to be needed.
 */
function loadSchema(): string {
  if (!existsSync(SCHEMA_PATH)) {
    throw new Error(
      `schema.graphql not found at ${SCHEMA_PATH}. It is generated and git-ignored — run ` +
        '`yarn generate:graphql` from the repo root before running this suite.',
    );
  }
  return readFileSync(SCHEMA_PATH, 'utf8');
}

function typeBlock(schema: string, name: string): string {
  const match = schema.match(new RegExp(`^type ${name} [^{]*\\{[^}]*\\}`, 'm'));
  if (!match) throw new Error(`type ${name} not found in schema.graphql`);
  return match[0];
}

/**
 * Field names of an `input` type in `schema.graphql`.
 *
 * The block runs to the `}` that opens a line: a brace inside it (a `@deprecated` reason quoting
 * an input object, as `AdminContextInput` has) never does. The field match is anchored to the
 * start of a line to skip words inside descriptions.
 */
function inputFields(schema: string, name: string): string[] {
  const match = schema.match(new RegExp(`^input ${name} \\{([\\s\\S]*?)^\\}`, 'm'));
  if (!match) throw new Error(`input ${name} not found in schema.graphql`);
  const fields = [...match[1]!.matchAll(/^\s{2}(\w+):/gm)].map(field => field[1]!);
  // A regex that stops matching would make every coverage check below pass
  // vacuously — the exact failure these tests exist to prevent.
  if (fields.length === 0) throw new Error(`no fields parsed from input ${name}`);
  return fields;
}

/** Values of an `enum` in `schema.graphql`, skipping the `"""` descriptions between them. */
function enumValues(schema: string, name: string): string[] {
  const match = schema.match(new RegExp(`^enum ${name} \\{([^}]*)\\}`, 'm'));
  if (!match) throw new Error(`enum ${name} not found in schema.graphql`);
  const values = [...match[1]!.matchAll(/^\s{2}([A-Z][A-Z0-9_]*)$/gm)].map(value => value[1]!);
  if (values.length === 0) throw new Error(`no values parsed from enum ${name}`);
  return values;
}

describe('generated schema contract', () => {
  it('Tag exposes a non-null ownerId', () => {
    expect(typeBlock(loadSchema(), 'Tag')).toContain('ownerId: UUID!');
  });

  it('TaxCategory exposes ownerId', () => {
    expect(typeBlock(loadSchema(), 'TaxCategory')).toMatch(/ownerId: UUID!?/);
  });

  // `chargeType` is derived from `__typename`, so a charge type
  // added upstream would quietly classify as `unknown` — data the model reads as
  // "not categorized" rather than "the connector is out of date".
  it('every charge implementation has a chargeType mapping', () => {
    const typenames = [...loadSchema().matchAll(/^type (\w+) implements Charge\b/gm)].map(
      match => match[1]!,
    );
    expect(typenames.length).toBeGreaterThan(0);
    expect([...typenames].sort()).toEqual([...KNOWN_CHARGE_TYPENAMES].sort());
  });

  /**
   * Every row a tool returns must name its owning business, or a caller with
   * several memberships cannot group a merged result. Transactions were the hole:
   * the type had no owner at all, so `accounter_get_transactions` returned rows
   * that could not be attributed. `Transaction.ownerId` was added upstream for
   * exactly this, and it is non-null — a nullable field would push the problem
   * back onto the caller.
   */
  it('Transaction exposes a non-null ownerId', () => {
    expect(loadSchema()).toMatch(/^interface Transaction \{[^}]*ownerId: UUID!/m);
  });

  // The interface being right is not enough: `transactionsByIDs` resolves to the
  // concrete types, so a missing field there would 404 the selection at runtime.
  it('every Transaction implementation exposes ownerId', () => {
    const schema = loadSchema();
    const implementations = [...schema.matchAll(/^type (\w+) implements Transaction\b/gm)].map(
      match => match[1]!,
    );
    expect(implementations.length).toBeGreaterThan(0);
    for (const name of implementations) {
      expect(typeBlock(schema, name)).toContain('ownerId: UUID!');
    }
  });

  // Transactions carry `amountLocal`/`exchangeRate` derived from these fields.
  it('Transaction exposes eventExchangeRates', () => {
    expect(loadSchema()).toMatch(/^interface Transaction \{[^}]*eventExchangeRates: ExchangeRates/m);
  });

  // Same row-attribution rule as Tag/TaxCategory/Transaction above: without it
  // `accounter_list_clients` cannot tag rows, and its defense-in-depth owner
  // filter — which drops any row outside the resolved scope — would drop every
  // row instead of none, turning a missing field into an empty result.
  it('Client exposes a non-null ownerId', () => {
    expect(typeBlock(loadSchema(), 'Client')).toContain('ownerId: UUID!');
  });

  /**
   * `accounter_list_businesses` reads `isClient` through an inline fragment on
   * `LtdFinancialEntity`, because `allBusinesses` is typed to the `Business`
   * interface which does not carry the field. That selection is only total
   * because `Business.__resolveType` returns `LtdFinancialEntity` for every
   * node. Pin the field here; the resolver half is pinned by the directory
   * tool's own suite, which asserts the `?? false` fallback rather than
   * assuming the fragment always matches.
   */
  it('LtdFinancialEntity exposes a non-null isClient', () => {
    expect(typeBlock(loadSchema(), 'LtdFinancialEntity')).toContain('isClient: Boolean!');
  });

  /**
   * The directory reports each business's matched tax category through the same
   * inline fragment, so it depends on the field living on `LtdFinancialEntity`
   * rather than on the `Business` interface. It is deliberately nullable
   * upstream — a business with no mapping yet — and the tool passes that `null`
   * through, so pin the nullability too: a change to `TaxCategory!` would mean
   * unmapped businesses now fail the selection instead of reporting `null`.
   */
  it('LtdFinancialEntity exposes a nullable taxCategory', () => {
    expect(typeBlock(loadSchema(), 'LtdFinancialEntity')).toMatch(/^ {2}taxCategory: TaxCategory$/m);
  });

  // The flags are only useful as filters if upstream can apply them before
  // paging. Filtering an already-sliced page would report "the clients on page
  // 1" while reading as "the clients".
  it('allBusinesses accepts a BusinessFilter input', () => {
    // Matched up to the return type rather than with a `[^)]*` run: argument
    // descriptions may contain parentheses.
    const args = loadSchema().match(/allBusinesses\([\s\S]*?\): PaginatedBusinesses/);
    expect(args?.[0]).toMatch(/^\s+filters: BusinessFilter$/m);
  });


  /**
   * The connector reads a client's Green Invoice id through
   * `integrations { greenInvoiceInfo { greenInvoiceId } }` and selects nothing
   * else on that type on purpose: `greenInvoiceId` resolves from a value already
   * in hand, while its siblings each call the external Green Invoice API. If the
   * nested shape were flattened upstream the selection would break loudly, which
   * is the good outcome — this pins it so the reason is on record.
   */
  it('ClientIntegrations exposes greenInvoiceInfo', () => {
    expect(typeBlock(loadSchema(), 'ClientIntegrations')).toContain(
      'greenInvoiceInfo: GreenInvoiceClient',
    );
  });

  /**
   * `accounter_create_contract` validates its enum inputs locally so a bad
   * value is a field-level VALIDATION_ERROR rather than a sanitized upstream
   * one. The lists are copies of the server enums; this is what keeps them
   * honest when a product, plan or cycle is added upstream.
   */
  it.each([
    ['BillingCycle', BILLING_CYCLES],
    ['Product', PRODUCTS],
    ['SubscriptionPlan', SUBSCRIPTION_PLANS],
  ] as const)('accounter_create_contract mirrors the %s enum', (name, values) => {
    expect([...enumValues(loadSchema(), name)].sort()).toEqual([...values].sort());
  });
});

/**
 * Filter-input coverage.
 *
 * The tools wrap upstream filter inputs, and the failure mode is silent: a field
 * added to `ChargeFilter`/`DocumentsFilters`/`TransactionsFilters` upstream is
 * simply unreachable through MCP, and nothing breaks — the model just cannot ask
 * for it. Several fields were missing exactly this way. These tests compare each
 * tool's input keys against the generated schema, so the next added field fails
 * the suite instead of going unnoticed.
 *
 * Fields intentionally renamed are declared in the per-tool alias maps, and the
 * `ChargeFilter` fields upstream accepts-but-ignores are declared in
 * `UNSUPPORTED_UPSTREAM_CHARGE_FILTER_FIELDS` — so an exception has to be
 * written down, not just absent.
 */
describe('tool inputs cover the upstream filter inputs', () => {
  it('accounter_get_charges accepts every honored ChargeFilter field', () => {
    const exposed = new Set(Object.keys(chargeFiltersInput.shape));
    const unsupported = new Set<string>(UNSUPPORTED_UPSTREAM_CHARGE_FILTER_FIELDS);
    const missing = inputFields(loadSchema(), 'ChargeFilter').filter(
      field => !exposed.has(field) && !unsupported.has(field),
    );
    expect(missing).toEqual([]);
  });

  // The exception list must stay an exception list: a field named there but
  // absent from the schema means the list is stale and silently excusing nothing.
  it('every unsupported-upstream ChargeFilter field still exists in the schema', () => {
    const schemaFields = new Set(inputFields(loadSchema(), 'ChargeFilter'));
    for (const field of UNSUPPORTED_UPSTREAM_CHARGE_FILTER_FIELDS) {
      expect(schemaFields.has(field)).toBe(true);
    }
  });

  it('accounter_search_charges accepts every honored ChargeFilter field', () => {
    const exposed = new Set(Object.keys(searchChargesTool.inputSchema.shape));
    const unsupported = new Set<string>(UNSUPPORTED_UPSTREAM_CHARGE_FILTER_FIELDS);
    const aliases: Record<string, string> = { ...SEARCH_CHARGES_FILTER_ALIASES };
    const missing = inputFields(loadSchema(), 'ChargeFilter')
      .filter(field => !unsupported.has(field))
      .filter(field => !exposed.has(aliases[field] ?? field));
    expect(missing).toEqual([]);
  });

  // An alias pointing at a field that no longer exists upstream would quietly
  // exempt a real field from the check above.
  it('every search_charges alias names a real ChargeFilter field', () => {
    const schemaFields = new Set(inputFields(loadSchema(), 'ChargeFilter'));
    for (const upstreamField of Object.keys(SEARCH_CHARGES_FILTER_ALIASES)) {
      expect(schemaFields.has(upstreamField)).toBe(true);
    }
  });

  it('accounter_get_documents accepts every DocumentsFilters field', () => {
    const exposed = new Set(Object.keys(documentsFiltersInput.shape));
    const aliases: Record<string, string> = { ...DOCUMENTS_FILTER_ALIASES };
    const missing = inputFields(loadSchema(), 'DocumentsFilters').filter(
      field => !exposed.has(aliases[field] ?? field),
    );
    expect(missing).toEqual([]);
  });

  it('accounter_list_businesses accepts every BusinessFilter field', () => {
    const exposed = new Set(Object.keys(listBusinessesInput.shape));
    const aliases: Record<string, string> = { ...LIST_BUSINESSES_FILTER_ALIASES };
    const missing = inputFields(loadSchema(), 'BusinessFilter').filter(
      field => !exposed.has(aliases[field] ?? field),
    );
    expect(missing).toEqual([]);
  });

  it('every list_businesses alias names a real BusinessFilter field', () => {
    const schemaFields = new Set(inputFields(loadSchema(), 'BusinessFilter'));
    for (const upstreamField of Object.keys(LIST_BUSINESSES_FILTER_ALIASES)) {
      expect(schemaFields.has(upstreamField)).toBe(true);
    }
  });

  it('accounter_get_transactions accepts every TransactionsFilters field', () => {
    const exposed = new Set(Object.keys(transactionFiltersInput.shape));
    const missing = inputFields(loadSchema(), 'TransactionsFilters').filter(
      field => !exposed.has(field),
    );
    expect(missing).toEqual([]);
  });

  // The enum vocabularies are duplicated as zod enums, so a value added upstream
  // would be rejected as invalid input rather than passed through.
  it('the charge enum vocabularies match the schema', () => {
    const schema = loadSchema();
    const enumValues = (name: string): string[] => {
      const match = schema.match(new RegExp(`^enum ${name} \\{([^}]*)\\}`, 'm'));
      if (!match) throw new Error(`enum ${name} not found in schema.graphql`);
      return [...match[1]!.matchAll(/^\s{2}(\w+)$/gm)].map(value => value[1]!);
    };
    expect([...CHARGE_TYPES].sort()).toEqual(enumValues('ChargeType').sort());
    expect([...ACCOUNTANT_STATUSES].sort()).toEqual(enumValues('AccountantStatus').sort());
    expect([...MISSING_CHARGE_INFO].sort()).toEqual(enumValues('MissingChargeInfo').sort());
    expect([...CHARGE_SORT_FIELDS].sort()).toEqual(enumValues('ChargeSortByField').sort());
    expect([...DOCUMENT_TYPES].sort()).toEqual(enumValues('DocumentType').sort());
  });
});

/**
 * The account-setup tools mirror their upstream inputs field for field, so a field added upstream
 * should fail here rather than be silently unreachable through the tool.
 */
describe('account-setup tools match their upstream inputs', () => {
  const toolFields = (shape: Record<string, unknown>) =>
    Object.keys(shape).filter(field => field !== 'memberBusinessId');

  it('accounter_create_tax_category exposes every InsertTaxCategoryInput field', () => {
    expect(toolFields(createTaxCategoryTool.inputSchema.shape).sort()).toEqual(
      inputFields(loadSchema(), 'InsertTaxCategoryInput').sort(),
    );
  });

  it('accounter_create_financial_account exposes every CreateFinancialAccountInput field', () => {
    const schema = loadSchema();
    const shape = createFinancialAccountTool.inputSchema.shape;
    // `ownerId` is the write target, not an input.
    expect([...toolFields(shape), 'ownerId'].sort()).toEqual(
      inputFields(schema, 'CreateFinancialAccountInput').sort(),
    );
    expect(Object.keys(shape.bankAccountDetails.unwrap().shape).sort()).toEqual(
      inputFields(schema, 'BankAccountInsertInput').sort(),
    );
    expect([...FINANCIAL_ACCOUNT_TYPES].sort()).toEqual(
      enumValues(schema, 'FinancialAccountType').sort(),
    );
    expect([...PRIVATE_OR_BUSINESS_TYPES].sort()).toEqual(
      enumValues(schema, 'PrivateOrBusinessType').sort(),
    );
  });

  it('accounter_update_admin_context exposes every AdminContextInput field it does not omit', () => {
    expect(
      [...toolFields(updateAdminContextTool.inputSchema.shape), ...ADMIN_CONTEXT_OMITTED_FIELDS].sort(),
    ).toEqual(inputFields(loadSchema(), 'AdminContextInput').sort());
  });

  it('accounter_update_admin_context reads every field it sets back off the result', () => {
    const resultFields = typeBlock(loadSchema(), 'AdminContextInfo');
    for (const field of toolFields(updateAdminContextTool.inputSchema.shape)) {
      const outputField = adminContextOutputField(field);
      expect(resultFields, `AdminContextInfo has no ${outputField}`).toMatch(
        new RegExp(`^\\s+${outputField}:`, 'm'),
      );
      expect(UPDATE_ADMIN_CONTEXT_MUTATION, `the mutation does not select ${outputField}`).toMatch(
        new RegExp(`^\\s+${outputField}\\b`, 'm'),
      );
    }
  });
});

/**
 * The misc expense writes mirror their upstream inputs field for field, so a field added upstream
 * fails here rather than going silently unreachable through the tools. The ids the tools take
 * besides the input (`chargeId`, and the update's `miscExpenseId`) are mutation arguments.
 */
describe('misc expense write tools match their upstream inputs', () => {
  const inputKeys = (shape: Record<string, unknown>, nonInput: readonly string[]) =>
    Object.keys(shape).filter(field => field !== 'memberBusinessId' && !nonInput.includes(field));

  it('accounter_create_misc_expense exposes every InsertMiscExpenseInput field', () => {
    expect(inputKeys(createMiscExpenseTool.inputSchema.shape, ['chargeId']).sort()).toEqual(
      inputFields(loadSchema(), 'InsertMiscExpenseInput').sort(),
    );
  });

  it('accounter_update_misc_expense exposes every UpdateMiscExpenseInput field', () => {
    const aliases: Record<string, string> = { ...UPDATE_MISC_EXPENSE_FIELD_ALIASES };
    const expected = inputFields(loadSchema(), 'UpdateMiscExpenseInput').map(
      field => aliases[field] ?? field,
    );
    expect(
      inputKeys(updateMiscExpenseTool.inputSchema.shape, ['chargeId', 'miscExpenseId']).sort(),
    ).toEqual(expected.sort());
  });
});
