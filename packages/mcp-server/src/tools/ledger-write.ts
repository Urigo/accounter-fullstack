import { z } from 'zod';
import type { McpLedgerStateQuery, McpRegenerateLedgerRecordsMutation } from '../gql/index.js';
import { UpstreamError } from '../upstream/graphql-client.js';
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
 *   each charge again afterwards and reports that: the record count, the ledger status, the
 *   generator's errors and whether the ledger balances.
 *
 * Which read-back fields carry the verdict, from the resolvers:
 *
 * - `metadata.invalidLedger` is the status the UI shows: INVALID when generating the ledger fails,
 *   reports errors or does not balance; DIFF when the stored records differ from what generating
 *   would write; VALID otherwise. It is the one to go by.
 * - `ledger.validate.isValid` is not a verdict: once the stored records match a fresh generation
 *   it ignores the generator's own errors, and right after a regeneration they always match. It
 *   read `true` on a charge the UI showed as INVALID ("Internal transfer Charge must include two
 *   main transactions"), so it is not reported. `validate.errors` is: those are the errors.
 * - `ledger.balance.unbalancedEntities` lists every entity whose net balance is not zero — tax
 *   categories such as income or expense accounts included, which normally carry one — not the
 *   entities that make a ledger unbalanced. Only `isBalanced` is reported; when it is false the
 *   errors name the unbalanced businesses.
 *
 * The read-back never turns a regeneration that went through into a failed call. Upstream answers
 * a GraphQL error for the whole query when one charge's field fails, so when the read of all the
 * charges fails the tool reads them one by one. A charge whose own read still fails keeps what the
 * mutation said about it (`regenerated`, `error`), with its status unknown (`ledgerStatus` and
 * `needsAttention` null) and the reason in `readBackError`.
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
          }
          validate {
            errors
          }
        }
      }
    }
  }
`;

type LedgerStateNode = Extract<
  NonNullable<NonNullable<McpLedgerStateQuery['nodes']>[number]>,
  { ledger: unknown }
>;

function ledgerStateNodes(state: McpLedgerStateQuery): Array<[string, LedgerStateNode]> {
  return (state.nodes ?? []).flatMap(node => (node && 'ledger' in node ? [[node.id, node]] : []));
}

/**
 * Reads the charges back after the regeneration. Upstream fails the whole query when one charge's
 * field fails, so a failed read of all the charges is retried one charge at a time; a charge whose
 * own read fails gets its message in `readBackErrors` instead of failing the call.
 */
async function readLedgerState(
  chargeIds: string[],
  context: ToolExecutionContext,
): Promise<{ byId: Map<string, LedgerStateNode>; readBackErrors: Map<string, string> }> {
  const read = (ids: string[]) =>
    context.client.query<McpLedgerStateQuery>(
      { query: LEDGER_STATE_QUERY, variables: { chargeIds: ids } },
      context.upstream,
      { longRunning: true },
    );
  const readBackErrors = new Map<string, string>();
  try {
    return { byId: new Map(ledgerStateNodes(await read(chargeIds))), readBackErrors };
  } catch (error) {
    if (!(error instanceof UpstreamError)) throw error;
    if (chargeIds.length === 1) {
      readBackErrors.set(chargeIds[0]!, error.message);
      return { byId: new Map(), readBackErrors };
    }
  }
  const byId = new Map<string, LedgerStateNode>();
  await Promise.all(
    chargeIds.map(async chargeId => {
      try {
        for (const [id, node] of ledgerStateNodes(await read([chargeId]))) byId.set(id, node);
      } catch (error) {
        if (!(error instanceof UpstreamError)) throw error;
        readBackErrors.set(chargeId, error.message);
      }
    }),
  );
  return { byId, readBackErrors };
}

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

  const { byId, readBackErrors } = await readLedgerState(chargeIds, context);

  const charges = chargeIds.map(chargeId => {
    const charge = byId.get(chargeId);
    const readBackError = readBackErrors.get(chargeId) ?? null;
    const ledgerStatus = charge?.metadata?.invalidLedger ?? null;
    return {
      chargeId,
      regenerated: !errors.has(chargeId),
      error: errors.get(chargeId) ?? null,
      ledgerCount: charge?.metadata?.ledgerCount ?? null,
      ledgerStatus,
      needsAttention: readBackError ? null : ledgerStatus !== 'VALID',
      validationErrors: charge ? charge.ledger.validate.errors : [],
      isBalanced: charge?.ledger.balance ? charge.ledger.balance.isBalanced : null,
      readBackError,
    };
  });
  const failed = charges.filter(charge => !charge.regenerated).length;
  const invalid = charges.filter(charge => charge.regenerated && charge.needsAttention).length;
  const unread = charges.filter(charge => charge.readBackError !== null).length;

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
      (unread > 0 ? `; the ledger status of ${unread} could not be read back` : '') +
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
    'back afterwards: `{ chargeId, regenerated, error, ledgerCount, ledgerStatus, ' +
    'needsAttention, validationErrors, isBalanced, readBackError }`. `ledgerStatus` is the status ' +
    'the Accounter UI shows: VALID; DIFF (the stored records differ from what generating would ' +
    'write); or INVALID (generation failed, reported errors or does not balance). ' +
    '`needsAttention` is true for anything but VALID, and `validationErrors` says what to fix (a ' +
    'missing counterparty, a missing rate, an internal-transfer charge without exactly two main, ' +
    'non-fee transactions, …). When a charge could not be read back after regenerating, ' +
    '`readBackError` says why and `ledgerStatus` and `needsAttention` are null; `regenerated` ' +
    'still says whether the regeneration went through. Alongside them: `requestedCount`, ' +
    '`regeneratedCount` and `failedCount`. ' +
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
