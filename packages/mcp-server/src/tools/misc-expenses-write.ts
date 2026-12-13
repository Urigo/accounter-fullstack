import { z } from 'zod';
import { ToolInputError } from '../errors/taxonomy.js';
import type {
  McpDeleteMiscExpenseMutation,
  McpInsertMiscExpenseMutation,
  McpMiscExpenseChargeQuery,
  McpMiscExpenseWriteEchoFragment,
  McpUpdateMiscExpenseMutation,
} from '../gql/index.js';
import { UpstreamError } from '../upstream/graphql-client.js';
import { parseCalendarDate, TIMELESS_DATE } from './dates.js';
import { CURRENCIES } from './documents-edit-write.js';
import { normalizeAmount, normalizeEntity } from './entity-shapes.js';
import { shapeWriteResult, writeResultDescription } from './output.js';
import type {
  ToolDefinition,
  ToolExecutionContext,
  ToolObservation,
  ToolResult,
} from './registry.js';
import {
  CONFIRM_DESCRIPTION_SUFFIX,
  confirmInput,
  WRITE_SCOPE_DESCRIPTION_SUFFIX,
  writeTargetBusinessIdInput,
} from './scope-input.js';

/**
 * Write tools on misc expenses: add one to a charge (`accounter_create_misc_expense`), edit or
 * move one (`accounter_update_misc_expense`), or delete one (`accounter_delete_misc_expense`).
 *
 * A misc expense is a hand-entered ledger movement on a charge, booked from a creditor to a
 * debtor: a platform fee the bank did not report as a row of its own, say. Without these tools
 * that took the UI. One entered by hand to stand in for something that later arrives as a real
 * row — a payment platform's fee, once the platform's own transactions are ingested — books the
 * same money twice until it is removed.
 *
 * Facts read off the ledger generator (`misc-expenses-ledger.helper.ts`) that the descriptions
 * state:
 *
 * - Each misc expense becomes one ledger record: the creditor on the credit side, the debtor on
 *   the debit side. A negative amount swaps the two sides.
 * - An amount in a currency other than the admin context's local currency is converted at the
 *   exchange rate of the value date. The record's value date is the day `valueDate` falls on, its
 *   invoice date `invoiceDate`, its description the expense's description.
 * - Creditor and debtor are financial entities: a business or a tax category alike (the UI's
 *   picker lists both).
 *
 * Facts read off `insertMiscExpense` that shape the create tool:
 *
 * - It loads the charge and fails, with a generic error, when there is none; the owner is the
 *   charge's owner. The tool reads the charge first, as the delete tool does, so a charge that is
 *   not in scope is a validation error naming `chargeId`.
 * - An `APPROVED` charge goes back to `PENDING` review.
 * - Nothing guards against a second identical row, so the description says to list the charge's
 *   misc expenses before calling again after an error or a timeout.
 *
 * Facts read off `updateMiscExpense` that shape the update tool:
 *
 * - Every column is written as `COALESCE($new, column)`: only the fields passed change, and a
 *   `null` would leave a field as it is rather than clear it, so the tool exposes no `null`.
 * - It takes only the expense id, so the tool takes the `chargeId` too and refuses an id that is
 *   not one of that charge's misc expenses before writing, as the delete tool does. The pre-read
 *   also captures the expense as it was, reported as `previous`.
 * - `UpdateMiscExpenseInput.chargeId` moves the expense to another charge. The tool calls it
 *   `moveToChargeId` (its own `chargeId` is the charge the expense is on, as in the delete tool)
 *   and reads the target charge first: the foreign key would accept a charge the caller cannot
 *   see, so a target that is not a charge in scope is refused before anything is written. There
 *   is no unlink: the all-zero UUID is not a charge.
 * - On a move, upstream deletes the former charge when the move left it empty. The mutation does
 *   not report it, so the tool reads the former charge again afterwards and reports
 *   `deletedChargeId` when it is gone. This tool's requests declare an agent client, and upstream
 *   refuses an agent a move that would empty a charge, so that does not happen through it.
 * - An `APPROVED` charge goes back to `PENDING` review — both charges, on a move.
 *
 * Facts read off `deleteMiscExpense` that shape the delete tool:
 *
 * - It takes only the expense id and returns `true`; it does not say which charge the expense
 *   was on. The tool therefore takes the `chargeId` too and reads the charge first: an id that is
 *   not one of that charge's misc expenses is refused before anything is deleted, and the
 *   expense as it was is reported back.
 * - When the deletion leaves the charge empty (no transactions, documents, misc expenses or
 *   other records of its own), upstream deletes the charge too. The tool reads the charge again
 *   afterwards and reports `deletedChargeId` when it is gone.
 * - An `APPROVED` charge goes back to `PENDING` review.
 *
 * None of the three regenerates the charge's ledger: run `accounter_regenerate_ledger` afterwards.
 *
 * Two guards upstream does not have: a zero amount and a creditor equal to the debtor are refused,
 * since either books a record that moves nothing.
 */

export const CREATE_MISC_EXPENSE_TOOL_NAME = 'accounter_create_misc_expense';
export const UPDATE_MISC_EXPENSE_TOOL_NAME = 'accounter_update_misc_expense';
export const DELETE_MISC_EXPENSE_TOOL_NAME = 'accounter_delete_misc_expense';

/**
 * Where an update input field differs in name from its `UpdateMiscExpenseInput` field. The tool's
 * own `chargeId` is the charge the expense is on now, so the move is spelled out.
 */
export const UPDATE_MISC_EXPENSE_FIELD_ALIASES = { chargeId: 'moveToChargeId' } as const;

const calendarDate = TIMELESS_DATE.refine(value => parseCalendarDate(value) !== null, {
  message: 'must be a real calendar date',
});

/** `YYYY-MM-DD`, or an ISO 8601 date-time with a `Z` or `±HH:MM` offset. */
const VALUE_DATE_PATTERN =
  /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2}))?$/;

const valueDateInput = z
  .string()
  .regex(
    VALUE_DATE_PATTERN,
    'must be YYYY-MM-DD or an ISO 8601 date-time with an offset, e.g. 2026-10-27T00:00:00Z',
  )
  .refine(
    value => parseCalendarDate(value.slice(0, 10)) !== null && !Number.isNaN(Date.parse(value)),
    { message: 'must be a real date and time' },
  );

/**
 * The `DateTime` upstream takes: a bare date is midnight UTC of that day, which falls on the same
 * day in UTC and in the tenant's (Israeli) timezone; a date-time is the same instant in UTC.
 */
export function toUpstreamDateTime(value: string): string {
  return value.length === 10 ? `${value}T00:00:00.000Z` : new Date(value).toISOString();
}

const nonZeroAmount = z.number().refine(value => value !== 0, { message: 'must not be zero' });

const ENTITY_LOOKUP =
  'A business or a tax category — resolve with accounter_list_businesses or ' +
  'accounter_list_tax_categories.';

const FIELD_DESCRIPTIONS = {
  creditorId:
    'The financial entity the amount is booked from: the credit side of the ledger record. ' +
    ENTITY_LOOKUP,
  debtorId:
    'The financial entity the amount is booked to: the debit side of the ledger record. ' +
    ENTITY_LOOKUP,
  amount:
    'The amount, in `currency`. A positive amount books it from the creditor to the debtor; a ' +
    'negative one swaps the ledger sides. Not zero.',
  currency:
    'The currency of `amount`. One other than the business’s local currency is converted in the ' +
    'ledger at the exchange rate of `valueDate`.',
  description: 'Free text, also the ledger record’s description.',
  invoiceDate: 'The ledger record’s invoice date, YYYY-MM-DD.',
  valueDate:
    'The ledger record’s value date, and the date of the exchange rate: YYYY-MM-DD (sent as ' +
    'midnight UTC) or an ISO 8601 date-time with an offset, e.g. 2026-10-27T00:00:00Z.',
} as const;

const createMiscExpenseInput = z.object({
  memberBusinessId: writeTargetBusinessIdInput,
  chargeId: z
    .string()
    .min(1)
    .describe(
      'The charge to add the misc expense to (from accounter_search_charges or ' +
        'accounter_get_charges).',
    ),
  creditorId: z.string().min(1).describe(FIELD_DESCRIPTIONS.creditorId),
  debtorId: z.string().min(1).describe(FIELD_DESCRIPTIONS.debtorId),
  amount: nonZeroAmount.describe(FIELD_DESCRIPTIONS.amount),
  currency: z.enum(CURRENCIES).describe(FIELD_DESCRIPTIONS.currency),
  description: z.string().min(1).max(1000).optional().describe(FIELD_DESCRIPTIONS.description),
  invoiceDate: calendarDate.describe(FIELD_DESCRIPTIONS.invoiceDate),
  valueDate: valueDateInput.describe(FIELD_DESCRIPTIONS.valueDate),
});
type CreateMiscExpenseInput = z.infer<typeof createMiscExpenseInput>;

const updateMiscExpenseInput = z.object({
  memberBusinessId: writeTargetBusinessIdInput,
  chargeId: z
    .string()
    .min(1)
    .describe('The charge the misc expense is on now (from accounter_get_misc_expenses).'),
  miscExpenseId: z
    .string()
    .min(1)
    .describe('The misc expense to edit (an id from accounter_get_misc_expenses).'),
  moveToChargeId: z
    .string()
    .min(1)
    .optional()
    .describe(
      'Move the misc expense onto this charge (one in scope; there is no unlink). A move that ' +
        'would leave the former charge empty is refused: merge the two charges with ' +
        '`accounter_merge_charges` instead.',
    ),
  creditorId: z.string().min(1).optional().describe(FIELD_DESCRIPTIONS.creditorId),
  debtorId: z.string().min(1).optional().describe(FIELD_DESCRIPTIONS.debtorId),
  amount: nonZeroAmount.optional().describe(FIELD_DESCRIPTIONS.amount),
  currency: z.enum(CURRENCIES).optional().describe(FIELD_DESCRIPTIONS.currency),
  description: z.string().min(1).max(1000).optional().describe(FIELD_DESCRIPTIONS.description),
  invoiceDate: calendarDate.optional().describe(FIELD_DESCRIPTIONS.invoiceDate),
  valueDate: valueDateInput.optional().describe(FIELD_DESCRIPTIONS.valueDate),
});
type UpdateMiscExpenseInput = z.infer<typeof updateMiscExpenseInput>;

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
  confirm: confirmInput,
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
          valueDate
        }
      }
    }
  }
`;

/** What the create and update mutations return: the expense as it now stands. */
const MISC_EXPENSE_WRITE_ECHO_FRAGMENT = /* GraphQL */ `
  fragment McpMiscExpenseWriteEcho on MiscExpense {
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
`;

// The fragment trails each operation: the write path checks that the document
// *starts* with `mutation`, so a leading fragment definition would be refused.
const INSERT_MISC_EXPENSE_MUTATION = /* GraphQL */ `
  mutation McpInsertMiscExpense($chargeId: UUID!, $fields: InsertMiscExpenseInput!) {
    insertMiscExpense(chargeId: $chargeId, fields: $fields) {
      ...McpMiscExpenseWriteEcho
    }
  }
  ${MISC_EXPENSE_WRITE_ECHO_FRAGMENT}
`;

const UPDATE_MISC_EXPENSE_MUTATION = /* GraphQL */ `
  mutation McpUpdateMiscExpense($id: UUID!, $fields: UpdateMiscExpenseInput!) {
    updateMiscExpense(id: $id, fields: $fields) {
      ...McpMiscExpenseWriteEcho
    }
  }
  ${MISC_EXPENSE_WRITE_ECHO_FRAGMENT}
`;

const DELETE_MISC_EXPENSE_MUTATION = /* GraphQL */ `
  mutation McpDeleteMiscExpense($id: UUID!) {
    deleteMiscExpense(id: $id)
  }
`;

type ChargeMiscExpense = NonNullable<
  Extract<McpMiscExpenseChargeQuery['node'], { miscExpenses: unknown }>
>['miscExpenses'][number];

/** The charge with its misc expenses, or `null` when the id is not a charge in scope. */
async function readMiscExpenseCharge(chargeId: string, context: ToolExecutionContext) {
  const data = await context.client.query<McpMiscExpenseChargeQuery>(
    { query: MISC_EXPENSE_CHARGE_QUERY, variables: { chargeId } },
    context.upstream,
  );
  return data.node && 'miscExpenses' in data.node ? data.node : null;
}

function chargeNotFound(path: string): ToolInputError {
  return new ToolInputError('Charge not found', [
    { path, message: 'no charge with this id in scope' },
  ]);
}

/** The charge's misc expense `miscExpenseId`, or a validation error naming the ones it has. */
function findExpenseOnCharge(
  miscExpenses: readonly ChargeMiscExpense[],
  miscExpenseId: string,
): ChargeMiscExpense {
  const expense = miscExpenses.find(item => item.id === miscExpenseId);
  if (!expense) {
    throw new ToolInputError('That misc expense is not on this charge', [
      {
        path: 'miscExpenseId',
        message: `the charge's misc expenses are: ${
          miscExpenses.map(item => item.id).join(', ') || 'none'
        }`,
      },
    ]);
  }
  return expense;
}

function refuseSameParties(creditorId: string, debtorId: string): void {
  if (creditorId === debtorId) {
    throw new ToolInputError('The creditor and the debtor are the same', [
      {
        path: 'debtorId',
        message: 'a misc expense booked from an entity to itself moves nothing',
      },
    ]);
  }
}

/** A misc expense in the shape `accounter_get_misc_expenses` returns (less `ownerId`). */
function miscExpenseRow(
  expense: ChargeMiscExpense | McpMiscExpenseWriteEchoFragment,
  chargeId: string,
) {
  return {
    id: expense.id,
    chargeId,
    amount: normalizeAmount(expense.amount),
    creditor: normalizeEntity(expense.creditor),
    debtor: normalizeEntity(expense.debtor),
    description: expense.description ?? null,
    invoiceDate: expense.invoiceDate,
    valueDate: expense.valueDate,
  };
}

async function createMiscExpenseHandler(
  input: CreateMiscExpenseInput,
  context: ToolExecutionContext,
): Promise<ToolResult> {
  refuseSameParties(input.creditorId, input.debtorId);
  const charge = await readMiscExpenseCharge(input.chargeId, context);
  if (!charge) throw chargeNotFound('chargeId');

  const fields: Record<string, unknown> = {
    creditorId: input.creditorId,
    debtorId: input.debtorId,
    amount: input.amount,
    currency: input.currency,
    invoiceDate: input.invoiceDate,
    valueDate: toUpstreamDateTime(input.valueDate),
  };
  if (input.description !== undefined) fields.description = input.description;

  const data = await context.client.mutate<McpInsertMiscExpenseMutation>(
    { query: INSERT_MISC_EXPENSE_MUTATION, variables: { chargeId: input.chargeId, fields } },
    context.upstream,
  );
  const created = data.insertMiscExpense;
  if (!created?.id) {
    throw new UpstreamError('UPSTREAM_ERROR', 'Misc expense creation failed', false);
  }

  return shapeWriteResult({
    action: 'create_misc_expense',
    outcome: {
      miscExpenseId: created.id,
      chargeId: created.chargeId,
      scope: { memberBusinessIds: context.readScope.memberBusinessIds },
    },
    items: { key: 'miscExpenses', values: [miscExpenseRow(created, created.chargeId)] },
    summary: `Created misc expense ${created.id} on charge ${created.chargeId}.`,
  });
}

/** The `UpdateMiscExpenseInput` fields to send, keyed by the tool field each came from. */
function updateFieldsOf(
  input: UpdateMiscExpenseInput,
): Array<[toolField: string, field: string, value: unknown]> {
  const entries: Array<[string, string, unknown]> = [];
  if (input.moveToChargeId !== undefined)
    entries.push(['moveToChargeId', 'chargeId', input.moveToChargeId]);
  if (input.creditorId !== undefined) entries.push(['creditorId', 'creditorId', input.creditorId]);
  if (input.debtorId !== undefined) entries.push(['debtorId', 'debtorId', input.debtorId]);
  if (input.amount !== undefined) entries.push(['amount', 'amount', input.amount]);
  if (input.currency !== undefined) entries.push(['currency', 'currency', input.currency]);
  if (input.description !== undefined) {
    entries.push(['description', 'description', input.description]);
  }
  if (input.invoiceDate !== undefined)
    entries.push(['invoiceDate', 'invoiceDate', input.invoiceDate]);
  if (input.valueDate !== undefined) {
    entries.push(['valueDate', 'valueDate', toUpstreamDateTime(input.valueDate)]);
  }
  return entries;
}

const SETTABLE_FIELDS =
  'moveToChargeId, creditorId, debtorId, amount, currency, description, invoiceDate or valueDate';

async function updateMiscExpenseHandler(
  input: UpdateMiscExpenseInput,
  context: ToolExecutionContext,
): Promise<ToolResult> {
  const entries = updateFieldsOf(input);
  if (entries.length === 0) {
    throw new ToolInputError('No misc expense changes requested', [
      { path: 'miscExpenseId', message: `provide at least one of ${SETTABLE_FIELDS}` },
    ]);
  }
  if (input.moveToChargeId === input.chargeId) {
    throw new ToolInputError('The misc expense is already on that charge', [
      { path: 'moveToChargeId', message: 'omit it to keep the misc expense on its charge' },
    ]);
  }

  const charge = await readMiscExpenseCharge(input.chargeId, context);
  if (!charge) throw chargeNotFound('chargeId');
  const expense = findExpenseOnCharge(charge.miscExpenses, input.miscExpenseId);
  refuseSameParties(input.creditorId ?? expense.creditor.id, input.debtorId ?? expense.debtor.id);
  if (input.moveToChargeId !== undefined) {
    const target = await readMiscExpenseCharge(input.moveToChargeId, context);
    if (!target) throw chargeNotFound('moveToChargeId');
  }

  const fields = Object.fromEntries(entries.map(([, field, value]) => [field, value]));
  const data = await context.client.mutate<McpUpdateMiscExpenseMutation>(
    { query: UPDATE_MISC_EXPENSE_MUTATION, variables: { id: input.miscExpenseId, fields } },
    context.upstream,
  );
  const updated = data.updateMiscExpense;
  if (!updated?.id) {
    throw new UpstreamError('UPSTREAM_ERROR', 'Misc expense update failed', false);
  }

  const moved = input.moveToChargeId !== undefined;
  // Upstream deletes the former charge when the move left it empty, and does not say so.
  const deletedChargeId =
    moved && !(await readMiscExpenseCharge(input.chargeId, context)) ? input.chargeId : null;
  const updatedFields = entries.map(([toolField]) => toolField);

  return shapeWriteResult({
    action: 'update_misc_expense',
    outcome: {
      miscExpenseId: updated.id,
      chargeId: updated.chargeId,
      movedFromChargeId: moved ? input.chargeId : null,
      deletedChargeId,
      updatedFields,
      previous: miscExpenseRow(expense, input.chargeId),
      scope: { memberBusinessIds: context.readScope.memberBusinessIds },
    },
    items: { key: 'miscExpenses', values: [miscExpenseRow(updated, updated.chargeId)] },
    summary:
      `Updated ${updatedFields.join(', ')} on misc expense ${updated.id}` +
      (moved ? `, moving it from charge ${input.chargeId} to ${updated.chargeId}` : '') +
      (deletedChargeId ? `; charge ${deletedChargeId} was left empty and was deleted.` : '.'),
  });
}

async function deleteMiscExpenseHandler(
  input: DeleteMiscExpenseInput,
  context: ToolExecutionContext,
): Promise<ToolResult> {
  const charge = await readMiscExpenseCharge(input.chargeId, context);
  if (!charge) throw chargeNotFound('chargeId');
  const expense = findExpenseOnCharge(charge.miscExpenses, input.miscExpenseId);

  const data = await context.client.mutate<McpDeleteMiscExpenseMutation>(
    { query: DELETE_MISC_EXPENSE_MUTATION, variables: { id: input.miscExpenseId } },
    { ...context.upstream, confirm: input.confirm },
  );
  if (data.deleteMiscExpense !== true) {
    throw new UpstreamError('UPSTREAM_ERROR', 'Misc expense deletion failed', false);
  }

  const after = await readMiscExpenseCharge(input.chargeId, context);
  const deletedChargeId = after ? null : input.chargeId;
  const deleted = miscExpenseRow(expense, input.chargeId);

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

function observeCreate(input: CreateMiscExpenseInput): ToolObservation {
  return { fields: { currency: input.currency } };
}

function observeUpdate(input: UpdateMiscExpenseInput, result: ToolResult): ToolObservation {
  const structured = result.structuredContent as { deletedChargeId?: string | null } | undefined;
  return {
    fields: {
      updatedFieldCount: updateFieldsOf(input).length,
      movesCharge: input.moveToChargeId !== undefined,
      deletedFormerCharge: !!structured?.deletedChargeId,
    },
  };
}

function observeDelete(_input: DeleteMiscExpenseInput, result: ToolResult): ToolObservation {
  const structured = result.structuredContent as { deletedChargeId?: string | null } | undefined;
  return { fields: { deletedCharge: !!structured?.deletedChargeId } };
}

export const createMiscExpenseTool: ToolDefinition<typeof createMiscExpenseInput> = {
  name: CREATE_MISC_EXPENSE_TOOL_NAME,
  description:
    'Add a misc expense to a charge: a hand-entered ledger movement booked from a creditor to a ' +
    'debtor, e.g. a fee no bank or card row reports on its own. It becomes one ledger record ' +
    'with the debtor debited and the creditor credited for `amount` in `currency`; a negative ' +
    'amount swaps the sides, and an amount in a currency other than the business’s local one is ' +
    'converted at the exchange rate of `valueDate`. `creditorId` and `debtorId` can each be a ' +
    'business or a tax category (resolve with `accounter_list_businesses` / ' +
    '`accounter_list_tax_categories`). Takes the `chargeId` (refused before anything is written ' +
    'if it is not a charge in scope), `creditorId`, `debtorId`, `amount`, `currency`, ' +
    '`invoiceDate` and `valueDate`, and an optional `description`. An APPROVED charge goes back ' +
    'to PENDING. The ledger is not regenerated: call `accounter_regenerate_ledger` afterwards. ' +
    'Nothing stops a duplicate: after an error or a timeout, list the charge’s misc expenses ' +
    'with `accounter_get_misc_expenses` before calling again. The echo under `miscExpenses` is ' +
    'the new expense as `{ id, chargeId, amount, creditor, debtor, description, invoiceDate, ' +
    'valueDate }`, alongside `miscExpenseId` and `chargeId`. ' +
    writeResultDescription('miscExpenses') +
    ' ' +
    WRITE_SCOPE_DESCRIPTION_SUFFIX,
  inputSchema: createMiscExpenseInput,
  policy: {
    requiredRoles: ['business_owner', 'accountant'],
    requiresBusinessScope: true,
    dataClassification: 'business',
    mutating: true,
  },
  handler: createMiscExpenseHandler,
  observe: observeCreate,
};

export const updateMiscExpenseTool: ToolDefinition<typeof updateMiscExpenseInput> = {
  name: UPDATE_MISC_EXPENSE_TOOL_NAME,
  description:
    'Edit a misc expense — a hand-entered ledger movement on a charge, booked from a creditor ' +
    '(credited in the ledger) to a debtor (debited) — or move it to another charge. Takes the ' +
    '`chargeId` it is on and the `miscExpenseId` (both from `accounter_get_misc_expenses`); an ' +
    'id that is not one of that charge’s misc expenses is refused before anything is written. ' +
    'Only the fields you pass change, and none can be cleared: `creditorId` / `debtorId` (a ' +
    'business or a tax category: `accounter_list_businesses` / ' +
    '`accounter_list_tax_categories`), `amount` (negative swaps the ledger sides), `currency`, ' +
    '`description`, `invoiceDate` and `valueDate` (also the exchange-rate date). ' +
    '`moveToChargeId` moves it onto another charge in scope; a move that would leave the former ' +
    'charge empty is refused, since the empty charge would be deleted: merge the two charges ' +
    'with `accounter_merge_charges` instead. An APPROVED charge goes ' +
    'back to PENDING (both charges, on a move). The ledger is not regenerated: call ' +
    '`accounter_regenerate_ledger` afterwards on every charge the edit touched. The echo under ' +
    '`miscExpenses` is the expense as it now stands; `previous` is the expense as it was, ' +
    'alongside `miscExpenseId`, `chargeId` (where it is now), `movedFromChargeId`, ' +
    '`deletedChargeId` and `updatedFields`. ' +
    writeResultDescription('miscExpenses') +
    ' ' +
    WRITE_SCOPE_DESCRIPTION_SUFFIX,
  inputSchema: updateMiscExpenseInput,
  policy: {
    requiredRoles: ['business_owner', 'accountant'],
    requiresBusinessScope: true,
    dataClassification: 'business',
    mutating: true,
  },
  handler: updateMiscExpenseHandler,
  observe: observeUpdate,
};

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
    CONFIRM_DESCRIPTION_SUFFIX +
    ' ' +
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
  observe: observeDelete,
};
