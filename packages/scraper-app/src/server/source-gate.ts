import type { SourceType } from '../shared/source-types.js';
import type { MissingAccount, MissingAccounts, ServerMessage } from '../shared/ws-protocol.js';
import { registerDiscoveredAccounts } from './account-discovery.js';
import type { AccountsGate, GateResult } from './accounts-gate.js';
import { checkAccounts, type ValidatedPayload } from './check-accounts.js';
import type { UploadClient } from './graphql/client.js';
import { getVault } from './vault-store.js';

/** Accounts a scrape found, as the Accounts tab knows them: by source type and payload. */
export type FoundAccounts = { sourceType: SourceType; payload: ValidatedPayload }[];

/**
 * An account to look up in Accounter before its transactions are fetched, with what the
 * "Create in Accounter" form is filled in with if it's missing. `id` is its identifier in the
 * Accounts tab, so an ignored account is not looked up.
 */
export type AccounterCandidate = { id: string; account: MissingAccount };

/**
 * Checks the accounts a scrape found, and pauses the task until the user has dealt with them.
 * Resolves with the identifiers the user chose to ignore; rejects when the user gives up.
 */
export type SourceGate = (
  found: FoundAccounts,
  candidates?: readonly AccounterCandidate[],
) => Promise<ReadonlySet<string>>;

type AccounterSource = Parameters<UploadClient['accountsSetUp']>[0];

/** The sources the server can check accounts for before an upload, by its name for them. */
const ACCOUNTER_SOURCES: Partial<Record<SourceType, AccounterSource>> = { leumi: 'LEUMI' };

function unique<T>(values: readonly T[]): T[] {
  return [...new Set(values)];
}

/**
 * Asks Accounter which of the candidates an upload would be refused for, and why. `null` when
 * none, or when it can't tell: a source or a server without the check, or one that can't be
 * reached. The upload checks again, and its refusal still lists the accounts, so the run only
 * loses the early warning.
 */
async function missingInAccounter(
  uploadClient: UploadClient,
  source: AccounterSource,
  candidates: readonly AccounterCandidate[],
): Promise<MissingAccounts | null> {
  if (candidates.length === 0) return null;
  let result: Awaited<ReturnType<UploadClient['accountsSetUp']>>;
  try {
    result = await uploadClient.accountsSetUp(
      source,
      candidates.map(({ account }) => ({
        accountNumber: account.number,
        accountType: account.type,
      })),
    );
  } catch (error) {
    console.warn({ error }, '[gate] could not check accounts in Accounter; the upload will');
    return null;
  }
  const accounts: MissingAccount[] = [];
  for (const { account } of candidates) {
    const refused = result.missing.find(
      m => m.accountNumber === account.number && m.accountType === account.type,
    );
    const listed = accounts.some(a => a.number === account.number && a.type === account.type);
    if (!refused || listed) continue;
    accounts.push({
      ...account,
      reason: refused.reason,
      ...(refused.setUpAs && { setUpAs: refused.setUpAs }),
    });
  }
  return accounts.length > 0 ? { businessId: result.businessId, accounts } : null;
}

/** Registers the accounts in the Accounts tab and reads their approval afresh. */
export async function approvalCheck(
  sourceId: string,
  found: FoundAccounts,
): Promise<Pick<GateResult, 'unknown' | 'ignored'>> {
  const unknown: string[] = [];
  const ignored: string[] = [];
  for (const { sourceType, payload } of found) {
    await registerDiscoveredAccounts(sourceType, sourceId, [payload]);
    const check = checkAccounts(sourceType, payload, getVault().accountRecords);
    unknown.push(...check.unknown);
    ignored.push(...check.ignored);
  }
  return { unknown: unique(unknown), ignored: unique(ignored) };
}

export function createSourceGate({
  gate,
  sourceId,
  sourceType,
  emit,
  uploadClient,
}: {
  gate: AccountsGate;
  sourceId: string;
  /** The task's own source type, which `task-blocked` names. */
  sourceType: SourceType;
  emit: (msg: ServerMessage) => void;
  uploadClient: UploadClient | null;
}): SourceGate {
  const accounterSource = ACCOUNTER_SOURCES[sourceType];
  return async (found, candidates = []) => {
    const evaluate = async (): Promise<GateResult> => {
      const approval = await approvalCheck(sourceId, found);
      const ignored = new Set(approval.ignored);
      const missing =
        uploadClient && accounterSource
          ? await missingInAccounter(
              uploadClient,
              accounterSource,
              candidates.filter(c => !ignored.has(c.id)),
            )
          : null;
      return { ...approval, missing };
    };
    const result = await gate.check({ sourceId, sourceType, emit, evaluate });
    return new Set(result.ignored);
  };
}
