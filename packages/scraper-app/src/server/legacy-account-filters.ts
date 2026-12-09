import { randomUUID } from 'node:crypto';
import type { AccountRecord, Vault } from './vault.js';

/**
 * Sources used to have their own accepted/ignored account and card lists, in their settings. The
 * Accounts tab now decides which accounts a source scrapes, so when a vault opens those lists move
 * into it and are cleared:
 *
 * - A listed card or account becomes an Accounts-tab record with that status.
 *   - An "ignored" list always wins: the old filter dropped a listed card even when the Accounts tab
 *     had accepted it, so it stays out of the upload.
 *   - An "accepted" list only fills in a pending record; one the user already accepted or ignored
 *     in the Accounts tab keeps that.
 * - Poalim's lists name accounts and branches separately, while the Accounts tab knows a Poalim
 *   account as `branch-account`, so they only update Poalim accounts the Accounts tab already has.
 *   An ignored account or branch that matches none of them stays in the source's options: the old
 *   filter kept such an account from ever being registered, so it may have no record yet.
 *   `registerDiscoveredAccounts` runs this again when Poalim lists a new account, which applies
 *   the entry to it and clears it.
 * - Isracard and Amex cards are known by their last four digits, so entries that aren't four digits
 *   could never match a card and are dropped.
 *
 * An "accepted" list used to drop every account it didn't name, silently. Those accounts now come up
 * as pending, so the first run pauses on them until the user accepts or ignores them.
 *
 * Returns the vault unchanged (the same object) when there is nothing to move.
 */
export function migrateLegacyAccountFilters(vault: Vault): Vault {
  const records = [...vault.accountRecords];
  let changed = false;

  function setStatus(
    sourceType: AccountRecord['sourceType'],
    sourceId: string,
    accountNumber: string,
    status: 'accepted' | 'ignored',
    { create }: { create: boolean },
  ) {
    const index = records.findIndex(
      r => r.sourceType === sourceType && r.accountNumber === accountNumber,
    );
    const existing = records[index];
    if (existing) {
      if (status === 'ignored' || existing.status === 'pending') {
        records[index] = { ...existing, status };
      }
    } else if (create) {
      records.push({ id: randomUUID(), sourceId, sourceType, accountNumber, status });
    }
  }

  function moveCards<
    S extends {
      id: string;
      options?: { acceptedCardNumbers?: string[]; ignoredCardNumbers?: string[] };
    },
  >(sourceType: AccountRecord['sourceType'], sources: S[]): S[] {
    return sources.map(source => {
      const { acceptedCardNumbers, ignoredCardNumbers, ...options } = source.options ?? {};
      if (!acceptedCardNumbers && !ignoredCardNumbers) return source;
      changed = true;
      const usable = (card: string) =>
        (sourceType !== 'isracard' && sourceType !== 'amex') || /^\d{4}$/.test(card);
      // Ignored first: a card in both lists was dropped, so it stays dropped.
      for (const card of (ignoredCardNumbers ?? []).filter(usable)) {
        setStatus(sourceType, source.id, card, 'ignored', { create: true });
      }
      for (const card of (acceptedCardNumbers ?? []).filter(usable)) {
        setStatus(sourceType, source.id, card, 'accepted', { create: true });
      }
      return { ...source, options: Object.keys(options).length > 0 ? options : undefined };
    });
  }

  const isracardAccounts = moveCards('isracard', vault.isracardAccounts);
  const amexAccounts = moveCards('amex', vault.amexAccounts);
  const calAccounts = moveCards('cal', vault.calAccounts);
  const maxAccounts = moveCards('max', vault.maxAccounts);

  const poalimAccounts = vault.poalimAccounts.map(source => {
    const {
      acceptedAccountNumbers,
      acceptedBranchNumbers,
      ignoredAccountNumbers,
      ignoredBranchNumbers,
      ...options
    } = source.options ?? {};
    if (
      !acceptedAccountNumbers &&
      !acceptedBranchNumbers &&
      !ignoredAccountNumbers &&
      !ignoredBranchNumbers
    ) {
      return source;
    }
    const listed = (list: string[] | undefined, value: string) => list?.includes(value) ?? false;
    const matchedAccounts = new Set<string>();
    const matchedBranches = new Set<string>();
    for (const record of vault.accountRecords) {
      if (record.sourceType !== 'poalim' || record.sourceId !== source.id) continue;
      const [branch = '', account = ''] = record.accountNumber.split('-');
      if (listed(ignoredAccountNumbers, account) || listed(ignoredBranchNumbers, branch)) {
        if (listed(ignoredAccountNumbers, account)) matchedAccounts.add(account);
        if (listed(ignoredBranchNumbers, branch)) matchedBranches.add(branch);
        setStatus('poalim', source.id, record.accountNumber, 'ignored', { create: false });
      } else if (
        (acceptedAccountNumbers?.length || acceptedBranchNumbers?.length) &&
        (!acceptedAccountNumbers?.length || listed(acceptedAccountNumbers, account)) &&
        (!acceptedBranchNumbers?.length || listed(acceptedBranchNumbers, branch))
      ) {
        setStatus('poalim', source.id, record.accountNumber, 'accepted', { create: false });
      }
    }
    // Keep what matched nothing yet, so the account is still ignored once Poalim lists it.
    const leftAccounts = ignoredAccountNumbers?.filter(a => !matchedAccounts.has(a)) ?? [];
    const leftBranches = ignoredBranchNumbers?.filter(b => !matchedBranches.has(b)) ?? [];
    const moved =
      acceptedAccountNumbers !== undefined ||
      acceptedBranchNumbers !== undefined ||
      leftAccounts.length !== (ignoredAccountNumbers?.length ?? 0) ||
      leftBranches.length !== (ignoredBranchNumbers?.length ?? 0);
    // Only ignored entries still waiting for their accounts: nothing to move yet.
    if (!moved) return source;
    changed = true;
    return {
      ...source,
      options: {
        ...options,
        ...(leftAccounts.length > 0 && { ignoredAccountNumbers: leftAccounts }),
        ...(leftBranches.length > 0 && { ignoredBranchNumbers: leftBranches }),
      },
    };
  });

  if (!changed) return vault;
  return {
    ...vault,
    poalimAccounts,
    isracardAccounts,
    amexAccounts,
    calAccounts,
    maxAccounts,
    accountRecords: records,
  };
}
