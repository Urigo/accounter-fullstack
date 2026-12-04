import { z } from 'zod';
import type { McpLedgerStateQuery, McpRegenerateLedgerRecordsMutation } from '../gql/index.js';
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
 * Write tool: regenerate the ledger records of one or more charges.
 *
 * Every edit the other write tools make — moving transactions or documents, setting a
 * counterparty, deleting a misc expense — changes what a charge's ledger should be, but none of
 * them rewrites the stored records. Until now the last step of a review was the UI's
 * "regenerate" button.
 *
 * Facts read off `regenerateLedgerRecords` that shape it:
 *
 * - It regenerates each charge on its own and answers one result per charge, in order: the
 *   charge's records, or a `CommonError` (charge not found, charge locked by the ledger lock,
 *   generation failed). One charge failing does not stop the others.
 * - A charge whose earliest date is on or before the admin context's `ledgerLock` is refused.
 * - It replaces stored records that differ, inserts missing ones and deletes surplus ones; an
 *   `APPROVED` charge whose ledger changed goes back to `PENDING` review.
 * - Its `records` are only the records it wrote, not the charge's whole ledger, so the tool reads
 *   each charge again afterwards and reports that: the record count, whether the ledger now
 *   validates (and the validation errors when it does not), and whether it balances (with the
 *   entities that do not).
 */

export const REGENERATE_LEDGER_TOOL_NAME = 'accounter_regenerate_ledger';

export const MAX_REGENERATE_CHARGES = 20;

const regenerateLedgerInput = z.object({
  memberBusinessId: writeTargetBusinessIdInput,
  chargeIds: z
    .array(z.string().min(1))
    .min(1)
    .max(MAX_REGENERATE_CHARGES)
    .describe(
      `The charges whose ledger to regenerate (1-${MAX_REGENERATE_CHARGES}), typically the ones ` +
        'just edited.',
    ),
});
type RegenerateLedgerInput = z.infer<typeof regenerateLedgerInput>;

const REGENERATE_LEDGER_MUTATION = /* GraphQL */ `
  mutation McpRegenerateLedgerRecords($chargeIds: [UUID!]!) {
    regenerateLedgerRecords(chargeIds: $chargeIds) {
      __typename
      ... on CommonError {
        message
      }
    }
  }
`;

const LEDGER_STATE_QUERY = /* GraphQL */ `
  query McpLedgerState($chargeIds: [ID!]!) {
    nodes(ids: $chargeIds) {
      ... on Charge {
        id
        metadata {
          ledgerCount
          invalidLedger
        }
        ledger {
          balance {
            isBalanced
            unbalancedEntities {
              entity {
                id
                name
              }
              balance {
                raw
                currency
              }
            }
          }
          validate {
            isValid
            errors
          }
        }
      }
    }
  }
`;

async function regenerateLedgerHandler(
  input: RegenerateLedgerInput,
  context: ToolExecutionContext,
): Promise<ToolResult> {
  const chargeIds = [...new Set(input.chargeIds)];
  const data = await context.client.mutate<McpRegenerateLedgerRecordsMutation>(
    { query: REGENERATE_LEDGER_MUTATION, variables: { chargeIds } },
    context.upstream,
    // Each charge's ledger is generated from all its transactions, documents and rates.
    { longRunning: true },
  );
  const errors = new Map<string, string>();
  for (const [index, result] of data.regenerateLedgerRecords.entries()) {
    if (result.__typename === 'CommonError') errors.set(chargeIds[index]!, result.message);
  }

  const state = await context.client.query<McpLedgerStateQuery>(
    { query: LEDGER_STATE_QUERY, variables: { chargeIds } },
    context.upstream,
    { longRunning: true },
  );
  const byId = new Map(
    (state.nodes ?? []).flatMap(node => (node && 'ledger' in node ? [[node.id, node]] : [])),
  );

  const charges = chargeIds.map(chargeId => {
    const charge = byId.get(chargeId);
    const balance = charge?.ledger.balance;
    return {
      chargeId,
      regenerated: !errors.has(chargeId),
      error: errors.get(chargeId) ?? null,
      ledgerCount: charge?.metadata?.ledgerCount ?? null,
      ledgerStatus: charge?.metadata?.invalidLedger ?? null,
      isValid: charge ? charge.ledger.validate.isValid : null,
      validationErrors: charge ? charge.ledger.validate.errors : [],
      isBalanced: balance ? balance.isBalanced : null,
      unbalancedEntities: (balance?.unbalancedEntities ?? []).map(item => ({
        entity: normalizeEntity(item.entity),
        balance: normalizeAmount(item.balance),
      })),
    };
  });
  const failed = charges.filter(charge => !charge.regenerated).length;
  const invalid = charges.filter(charge => charge.regenerated && charge.isValid === false).length;

  return shapeWriteResult({
    action: 'regenerate_ledger',
    outcome: {
      requestedCount: chargeIds.length,
      regeneratedCount: chargeIds.length - failed,
      failedCount: failed,
      scope: { memberBusinessIds: context.readScope.memberBusinessIds },
    },
    items: { key: 'charges', values: charges },
    summary:
      `Regenerated the ledger of ${chargeIds.length - failed} of ${chargeIds.length} charge(s)` +
      (failed > 0 ? `; ${failed} failed` : '') +
      (invalid > 0 ? `; ${invalid} still do not validate` : '') +
      '.',
  });
}

function observe(input: RegenerateLedgerInput, result: ToolResult): ToolObservation {
  const structured = result.structuredContent as { failedCount?: number } | undefined;
  return {
    fields: { requestedChargeCount: input.chargeIds.length, failedCount: structured?.failedCount },
  };
}

export const regenerateLedgerTool: ToolDefinition<typeof regenerateLedgerInput> = {
  name: REGENERATE_LEDGER_TOOL_NAME,
  description:
    'Regenerate the ledger records of 1–20 charges, as the UI’s regenerate button does — the ' +
    'last step after moving transactions or documents, setting counterparties or deleting misc ' +
    'expenses, none of which rewrites the stored ledger. Each charge is regenerated on its own: ' +
    'one failing (not found, locked by the ledger lock, generation error) does not stop the ' +
    'others. Records that differ are replaced, missing ones added and surplus ones deleted; an ' +
    'APPROVED charge whose ledger changed goes back to PENDING. Each row under `charges` is read ' +
    'back afterwards: `{ chargeId, regenerated, error, ledgerCount, ledgerStatus, isValid, ' +
    'validationErrors, isBalanced, unbalancedEntities }` — `isValid` false or `isBalanced` false ' +
    'means the charge still needs fixing (a missing counterparty, a missing rate, …), alongside ' +
    '`requestedCount`, `regeneratedCount` and `failedCount`. ' +
    writeResultDescription('charges') +
    ' ' +
    WRITE_SCOPE_DESCRIPTION_SUFFIX,
  inputSchema: regenerateLedgerInput,
  policy: {
    requiredRoles: ['business_owner', 'accountant'],
    requiresBusinessScope: true,
    dataClassification: 'business',
    mutating: true,
  },
  handler: regenerateLedgerHandler,
  observe,
};
