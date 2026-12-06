import { randomUUID } from 'node:crypto';
import type { AccountRecord, Vault } from './vault.js';

/**
 * Sources used to have their own accepted/ignored account and card lists, in their settings. The
 * Accounts tab now decides which accounts a source scrapes, so when a vault opens those lists move
 * into it and are cleared:
 *
 * - A listed card or account becomes an Accounts-tab record with that status. One the user already
 *   accepted or ignored in the Accounts tab keeps that; a pending one takes the list's status.
 * - Poalim's lists name accounts and branches separately, while the Accounts tab knows a Poalim
 *   account as `branch-account`, so they only update Poalim accounts the Accounts tab already has.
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
      if (existing.status === 'pending') records[index] = { ...existing, status };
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
      // Ignored first: a card in both lists was dropped, so it stays dropped.
      for (const card of ignoredCardNumbers ?? []) {
        setStatus(sourceType, source.id, card, 'ignored', { create: true });
      }
      for (const card of acceptedCardNumbers ?? []) {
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
    changed = true;
    const listed = (list: string[] | undefined, value: string) => list?.includes(value) ?? false;
    for (const record of vault.accountRecords) {
      if (record.sourceType !== 'poalim' || record.sourceId !== source.id) continue;
      const [branch = '', account = ''] = record.accountNumber.split('-');
      if (listed(ignoredAccountNumbers, account) || listed(ignoredBranchNumbers, branch)) {
        setStatus('poalim', source.id, record.accountNumber, 'ignored', { create: false });
      } else if (
        (acceptedAccountNumbers?.length || acceptedBranchNumbers?.length) &&
        (!acceptedAccountNumbers?.length || listed(acceptedAccountNumbers, account)) &&
        (!acceptedBranchNumbers?.length || listed(acceptedBranchNumbers, branch))
      ) {
        setStatus('poalim', source.id, record.accountNumber, 'accepted', { create: false });
      }
    }
    return { ...source, options };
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
