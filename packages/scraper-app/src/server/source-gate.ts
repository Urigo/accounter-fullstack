import type { SourceType } from '../shared/source-types.js';
import type { ServerMessage } from '../shared/ws-protocol.js';
import { registerDiscoveredAccounts } from './account-discovery.js';
import type { AccountsGate, GateResult } from './accounts-gate.js';
import { checkAccounts, type ValidatedPayload } from './check-accounts.js';
import { getVault } from './vault-store.js';

/** Accounts a scrape found, as the Accounts tab knows them: by source type and payload. */
export type FoundAccounts = { sourceType: SourceType; payload: ValidatedPayload }[];

/**
 * Checks the accounts a scrape found, and pauses the task until the user has dealt with them.
 * Resolves with the identifiers the user chose to ignore; rejects when the user gives up.
 */
export type SourceGate = (found: FoundAccounts) => Promise<ReadonlySet<string>>;

function unique<T>(values: readonly T[]): T[] {
  return [...new Set(values)];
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
}: {
  gate: AccountsGate;
  sourceId: string;
  /** The task's own source type, which `task-blocked` names. */
  sourceType: SourceType;
  emit: (msg: ServerMessage) => void;
}): SourceGate {
  return async found => {
    const evaluate = async (): Promise<GateResult> => ({
      ...(await approvalCheck(sourceId, found)),
      missing: null,
    });
    const result = await gate.check({ sourceId, sourceType, emit, evaluate });
    return new Set(result.ignored);
  };
}
