import { describe, expect, it } from 'vitest';
import { toolRegistry } from '../registry-instance.js';

/**
 * The tool description is the only channel that reaches the model.
 *
 * Claude Desktop shows it neither `structuredContent` nor a declared
 * `outputSchema` — both measured, see `docs/connector-gaps-and-decisions.md`.
 * Asked what a tool returns, the model could infer that rows existed and could
 * not determine what they were keyed under. Anything it needs about a result
 * has to be written in prose.
 *
 * These are mechanical guards on that prose. They cannot judge whether a
 * description is *good*; they check the two properties that are objectively
 * checkable and were objectively missing.
 */

/** Every tool that shapes rows into the shared list envelope, and its key. */
const LIST_TOOLS: ReadonlyArray<readonly [tool: string, itemsKey: string]> = [
  ['accounter_list_business_memberships', 'businesses'],
  ['accounter_explain_terminology', 'terms'],
  ['accounter_search_charges', 'charges'],
  ['accounter_get_charges', 'charges'],
  ['accounter_get_transactions', 'transactions'],
  ['accounter_list_financial_accounts', 'accounts'],
  ['accounter_get_account_balances', 'balances'],
  ['accounter_list_uncategorized_transaction_groups', 'groups'],
  ['accounter_get_documents', 'documents'],
  ['accounter_get_ledger_records', 'ledgerRecords'],
  ['accounter_get_misc_expenses', 'miscExpenses'],
  ['accounter_list_clients', 'clients'],
  ['accounter_get_contracts', 'contracts'],
  ['accounter_list_security_holdings', 'holdings'],
  ['accounter_get_security_executions', 'executions'],
  ['accounter_list_tags', 'tags'],
  ['accounter_list_tax_categories', 'taxCategories'],
  ['accounter_get_business_details', 'businesses'],
  ['accounter_list_transfer_beneficiaries', 'beneficiaries'],
  ['accounter_list_sort_codes', 'sortCodes'],
  ['accounter_list_businesses', 'businesses'],
  ['accounter_balance_report', 'rows'],
  // Keyed by the requested `section`; checked here by `income`, and the test
  // below checks the other two sections are named as well.
  ['accounter_vat_report', 'income'],
];

function describedBy(name: string): string {
  const tool = toolRegistry.list().find(t => t.name === name);
  expect(tool, `${name} is not registered`).toBeDefined();
  return tool!.description;
}

describe('tool descriptions are well-formed', () => {
  /**
   * A description is assembled by concatenating string literals, which makes it
   * easy to leave a stray `\n` escape or a doubled space at a join. Both reach
   * the model verbatim and both are invisible in a diff — this was written
   * after doing exactly that.
   */
  it.each(toolRegistry.list().map(tool => [tool.name, tool.description] as const))(
    '%s is one clean line',
    (name, description) => {
      expect(description, `${name} contains a line break`).not.toMatch(/[\n\r]/);
      expect(description, `${name} contains a doubled space`).not.toMatch(/ {2}/);
      expect(description.trim(), `${name} has stray outer whitespace`).toBe(description);
    },
  );
});

describe('tool descriptions document their own result', () => {
  it('covers every list-producing tool in the registry', () => {
    // A tool added later must be added here too, or its description goes
    // unchecked — which is exactly how the gap this fixes came about.
    const listed = new Set(LIST_TOOLS.map(([name]) => name));
    const writeTools = toolRegistry
      .list()
      .filter(tool => tool.policy.mutating)
      .map(tool => tool.name);
    const unaccounted = toolRegistry
      .list()
      .map(tool => tool.name)
      .filter(name => !listed.has(name) && !writeTools.includes(name));

    expect(unaccounted, 'these tools are neither listed above nor write tools').toEqual([]);
  });

  it.each(LIST_TOOLS)('%s names the key its rows arrive under (`%s`)', (name, itemsKey) => {
    expect(
      describedBy(name),
      `${name} never tells the model its rows are under \`${itemsKey}\` — it cannot find them`,
    ).toContain(`\`${itemsKey}\``);
  });

  it.each(LIST_TOOLS)('%s documents the result envelope', (name, _itemsKey) => {
    const description = describedBy(name);

    // Emitted by `resultEnvelopeDescription`, so this also catches a tool that
    // hand-rolls the sentence and drifts from what the envelope really carries.
    for (const field of ['returnedCount', 'totalCount', 'truncated', 'continuation']) {
      expect(description, `${name} does not document \`${field}\``).toContain(`\`${field}\``);
    }
  });

  // The VAT report's items key is whichever `section` was requested, so its
  // description must name all three — not just the one `LIST_TOOLS` checks.
  it('accounter_vat_report names every key its rows can arrive under', () => {
    const description = describedBy('accounter_vat_report');
    for (const section of ['income', 'expenses', 'missingInfo']) {
      expect(description).toContain(`\`${section}\``);
    }
  });

  /**
   * The write tools shape a different envelope, and documented nothing about it
   * — a model that has just changed data could not tell from the description
   * what confirmation to expect, including that `itemsOmitted` means the write
   * applied and only the echo was dropped.
   */
  it.each([
    ['accounter_update_charges_tags', 'charges'],
    ['accounter_create_tag', 'tags'],
    ['accounter_upload_documents', 'results'],
    ['accounter_update_charge', 'charges'],
    ['accounter_update_charges', 'charges'],
    ['accounter_merge_charges', 'charges'],
    ['accounter_update_transactions', 'transactions'],
    ['accounter_update_document', 'documents'],
    ['accounter_delete_document', 'documents'],
    ['accounter_create_business', 'businesses'],
    ['accounter_update_business', 'businesses'],
    ['accounter_set_transfer_beneficiary_business', 'beneficiaries'],
    ['accounter_create_contract', 'contracts'],
    ['accounter_create_client', 'clients'],
    ['accounter_create_tax_category', 'taxCategories'],
    ['accounter_create_financial_account', 'financialAccounts'],
    ['accounter_update_admin_context', 'fields'],
    ['accounter_create_misc_expense', 'miscExpenses'],
    ['accounter_update_misc_expense', 'miscExpenses'],
    ['accounter_delete_misc_expense', 'miscExpenses'],
    ['accounter_regenerate_ledger', 'charges'],
  ])('%s documents its write result (`%s`)', (name, itemsKey) => {
    const description = describedBy(name);

    for (const field of [itemsKey, 'ok', 'action', 'itemsOmitted']) {
      expect(description, `${name} does not document \`${field}\``).toContain(`\`${field}\``);
    }
  });

  /**
   * Deferred loading means the model sees roughly the first sentence until it
   * chooses to load the full definition. A first sentence that only restates
   * the tool's own name spends that budget on nothing.
   */
  it.each(LIST_TOOLS)('%s says what it returns in its first sentence', (name, _itemsKey) => {
    const [first = ''] = describedBy(name).split(/(?<=\.)\s/);

    expect(first.length, `${name}'s first sentence is too thin to decide on`).toBeGreaterThan(40);
  });
});
