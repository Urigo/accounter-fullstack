import { z } from 'zod';
import type { McpGetMiscExpensesQuery } from '../gql/index.js';
import { normalizeAmount, normalizeEntity } from './entity-shapes.js';
import { resultEnvelopeDescription, shapeListResult } from './output.js';
import type { ToolDefinition, ToolExecutionContext, ToolResult } from './registry.js';
import { memberBusinessIdsInput, SCOPE_DESCRIPTION_SUFFIX } from './scope-input.js';

/**
 * Read-only: the misc expenses of one or more charges.
 *
 * A misc expense is a hand-entered ledger movement on a charge (a fee the bank did not report as
 * a row of its own, say), booked from a creditor to a debtor. `accounter_get_charges` reports only
 * how many a charge has (`miscExpensesCount`); this lists them, with the ids
 * `accounter_update_misc_expense` and `accounter_delete_misc_expense` take.
 *
 * Charges are read through `nodes`, which answers `null` for an id that is not a charge (or not
 * one the caller can see) instead of failing the whole request as `chargesByIDs` does; such ids
 * are reported under `missingChargeIds`.
 */

export const GET_MISC_EXPENSES_TOOL_NAME = 'accounter_get_misc_expenses';

export const MAX_MISC_EXPENSE_CHARGES = 50;

const getMiscExpensesInput = z.object({
  memberBusinessIds: memberBusinessIdsInput,
  chargeIds: z
    .array(z.string().min(1))
    .min(1)
    .max(MAX_MISC_EXPENSE_CHARGES)
    .describe(
      `The charges whose misc expenses to list (1-${MAX_MISC_EXPENSE_CHARGES}). Find ids with ` +
        'accounter_search_charges; accounter_get_charges reports `miscExpensesCount` per charge.',
    ),
});
type GetMiscExpensesInput = z.infer<typeof getMiscExpensesInput>;

const GET_MISC_EXPENSES_QUERY = /* GraphQL */ `
  query McpGetMiscExpenses($chargeIds: [ID!]!) {
    nodes(ids: $chargeIds) {
      ... on Charge {
        id
        owner {
          id
        }
        miscExpenses {
          id
          chargeId
          amount {
            raw
            currency
          }
          creditor {
            id
            name
          }
          debtor {
            id
            name
          }
          description
          invoiceDate
          valueDate
        }
      }
    }
  }
`;

async function handler(
  input: GetMiscExpensesInput,
  context: ToolExecutionContext,
): Promise<ToolResult> {
  const chargeIds = [...new Set(input.chargeIds)];
  const data = await context.client.query<McpGetMiscExpensesQuery>(
    { query: GET_MISC_EXPENSES_QUERY, variables: { chargeIds } },
    context.upstream,
  );

  const inScope = new Set(context.readScope.memberBusinessIds);
  const found = new Set<string>();
  const miscExpenses = (data.nodes ?? []).flatMap(node => {
    if (!node || !('miscExpenses' in node) || !inScope.has(node.owner.id)) return [];
    found.add(node.id);
    return node.miscExpenses.map(expense => ({
      id: expense.id,
      chargeId: expense.chargeId,
      ownerId: node.owner.id,
      amount: normalizeAmount(expense.amount),
      creditor: normalizeEntity(expense.creditor),
      debtor: normalizeEntity(expense.debtor),
      description: expense.description ?? null,
      invoiceDate: expense.invoiceDate,
      valueDate: expense.valueDate,
    }));
  });
  const missingChargeIds = chargeIds.filter(id => !found.has(id));

  return shapeListResult({
    items: miscExpenses,
    itemsKey: 'miscExpenses',
    extra: {
      scope: { memberBusinessIds: context.readScope.memberBusinessIds },
      missingChargeIds,
    },
    summarize: shown =>
      `Found ${shown} misc expense(s) on ${found.size} charge(s)` +
      (missingChargeIds.length > 0 ? `; ${missingChargeIds.length} charge id(s) not found.` : '.'),
  });
}

export const getMiscExpensesTool: ToolDefinition<typeof getMiscExpensesInput> = {
  name: GET_MISC_EXPENSES_TOOL_NAME,
  description:
    'List the misc expenses of one or more charges: hand-entered ledger movements on a charge, ' +
    'each booked from a `creditor` to a `debtor`, as `{ id, chargeId, ownerId, amount, creditor, ' +
    'debtor, description, invoiceDate, valueDate }`. Takes `chargeIds` (1–50). ' +
    '`accounter_get_charges` only counts them (`miscExpensesCount`); use this for the ids ' +
    '`accounter_update_misc_expense` and `accounter_delete_misc_expense` take. A charge id that ' +
    'is not found or not in scope is ' +
    'listed under `missingChargeIds`. Read-only. ' +
    resultEnvelopeDescription('miscExpenses') +
    ' ' +
    SCOPE_DESCRIPTION_SUFFIX,
  inputSchema: getMiscExpensesInput,
  policy: { requiresBusinessScope: true, dataClassification: 'business' },
  handler,
};
