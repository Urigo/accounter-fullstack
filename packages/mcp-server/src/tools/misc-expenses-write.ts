import { z } from 'zod';
import { ToolInputError } from '../errors/taxonomy.js';
import type { McpDeleteMiscExpenseMutation, McpMiscExpenseChargeQuery } from '../gql/index.js';
import { UpstreamError } from '../upstream/graphql-client.js';
import { normalizeAmount, normalizeEntity } from './entity-shapes.js';
import { shapeWriteResult, writeResultDescription } from './output.js';
import type {
  ToolDefinition,
  ToolExecutionContext,
  ToolObservation,
  ToolResult,
} from './registry.js';
import { WRITE_SCOPE_DESCRIPTION_SUFFIX, writeTargetBusinessIdInput } from './scope-input.js';

/**
 * Write tool: delete a misc expense.
 *
 * A misc expense entered by hand to stand in for something that later arrives as a real row —
 * a payment platform's fee, once the platform's own transactions are ingested — books the same
 * money twice until it is removed. Without this tool that took the UI.
 *
 * Facts read off `deleteMiscExpense` that shape it:
 *
 * - It takes only the expense id and returns `true`; it does not say which charge the expense
 *   was on. The tool therefore takes the `chargeId` too and reads the charge first: an id that is
 *   not one of that charge's misc expenses is refused before anything is deleted, and the
 *   expense as it was is reported back.
 * - When the deletion leaves the charge empty (no transactions, documents, misc expenses or
 *   other records of its own), upstream deletes the charge too. The tool reads the charge again
 *   afterwards and reports `deletedChargeId` when it is gone.
 * - An `APPROVED` charge goes back to `PENDING` review.
 * - It does not regenerate the charge's ledger: run `accounter_regenerate_ledger` afterwards.
 */

export const DELETE_MISC_EXPENSE_TOOL_NAME = 'accounter_delete_misc_expense';

const deleteMiscExpenseInput = z.object({
  memberBusinessId: writeTargetBusinessIdInput,
  chargeId: z
    .string()
    .min(1)
    .describe('The charge the misc expense is on (from accounter_get_misc_expenses).'),
  miscExpenseId: z
    .string()
    .min(1)
    .describe('The misc expense to delete (an id from accounter_get_misc_expenses).'),
});
type DeleteMiscExpenseInput = z.infer<typeof deleteMiscExpenseInput>;

const MISC_EXPENSE_CHARGE_QUERY = /* GraphQL */ `
  query McpMiscExpenseCharge($chargeId: ID!) {
    node(id: $chargeId) {
      ... on Charge {
        id
        miscExpenses {
          id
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
        }
      }
    }
  }
`;

const DELETE_MISC_EXPENSE_MUTATION = /* GraphQL */ `
  mutation McpDeleteMiscExpense($id: UUID!) {
    deleteMiscExpense(id: $id)
  }
`;

async function deleteMiscExpenseHandler(
  input: DeleteMiscExpenseInput,
  context: ToolExecutionContext,
): Promise<ToolResult> {
  const readCharge = async () => {
    const data = await context.client.query<McpMiscExpenseChargeQuery>(
      { query: MISC_EXPENSE_CHARGE_QUERY, variables: { chargeId: input.chargeId } },
      context.upstream,
    );
    return data.node && 'miscExpenses' in data.node ? data.node : null;
  };

  const charge = await readCharge();
  if (!charge) {
    throw new ToolInputError('Charge not found', [
      { path: 'chargeId', message: 'no charge with this id in scope' },
    ]);
  }
  const expense = charge.miscExpenses.find(item => item.id === input.miscExpenseId);
  if (!expense) {
    throw new ToolInputError('That misc expense is not on this charge', [
      {
        path: 'miscExpenseId',
        message: `the charge's misc expenses are: ${
          charge.miscExpenses.map(item => item.id).join(', ') || 'none'
        }`,
      },
    ]);
  }

  const data = await context.client.mutate<McpDeleteMiscExpenseMutation>(
    { query: DELETE_MISC_EXPENSE_MUTATION, variables: { id: input.miscExpenseId } },
    context.upstream,
  );
  if (data.deleteMiscExpense !== true) {
    throw new UpstreamError('UPSTREAM_ERROR', 'Misc expense deletion failed', false);
  }

  const after = await readCharge();
  const deletedChargeId = after ? null : input.chargeId;
  const deleted = {
    id: expense.id,
    chargeId: input.chargeId,
    amount: normalizeAmount(expense.amount),
    creditor: normalizeEntity(expense.creditor),
    debtor: normalizeEntity(expense.debtor),
    description: expense.description ?? null,
    invoiceDate: expense.invoiceDate,
  };

  return shapeWriteResult({
    action: 'delete_misc_expense',
    outcome: {
      miscExpenseId: expense.id,
      chargeId: input.chargeId,
      remainingMiscExpenseCount: after ? after.miscExpenses.length : 0,
      deletedChargeId,
      scope: { memberBusinessIds: context.readScope.memberBusinessIds },
    },
    items: { key: 'miscExpenses', values: [deleted] },
    summary:
      `Deleted misc expense ${expense.id} from charge ${input.chargeId}` +
      (deletedChargeId ? '; the charge was left empty and was deleted too.' : '.'),
  });
}

function observe(_input: DeleteMiscExpenseInput, result: ToolResult): ToolObservation {
  const structured = result.structuredContent as { deletedChargeId?: string | null } | undefined;
  return { fields: { deletedCharge: !!structured?.deletedChargeId } };
}

export const deleteMiscExpenseTool: ToolDefinition<typeof deleteMiscExpenseInput> = {
  name: DELETE_MISC_EXPENSE_TOOL_NAME,
  description:
    'Delete a misc expense — a hand-entered ledger movement on a charge — e.g. one entered to ' +
    'stand in for a fee that has since arrived as a real transaction, which would otherwise be ' +
    'booked twice. Takes the `chargeId` and the `miscExpenseId` (both from ' +
    '`accounter_get_misc_expenses`); an id that is not one of that charge’s misc expenses is ' +
    'refused before anything is deleted. Not reversible from here. If the charge is left with no ' +
    'transactions, documents or other records, upstream deletes it too, reported as ' +
    '`deletedChargeId`. An APPROVED charge goes back to PENDING. The ledger is not regenerated: ' +
    'call `accounter_regenerate_ledger` afterwards. The echo under `miscExpenses` is the deleted ' +
    'expense as it was, alongside `miscExpenseId`, `chargeId` and `remainingMiscExpenseCount`. ' +
    writeResultDescription('miscExpenses') +
    ' ' +
    WRITE_SCOPE_DESCRIPTION_SUFFIX,
  inputSchema: deleteMiscExpenseInput,
  policy: {
    requiredRoles: ['business_owner', 'accountant'],
    requiresBusinessScope: true,
    dataClassification: 'business',
    mutating: true,
  },
  handler: deleteMiscExpenseHandler,
  observe,
};
