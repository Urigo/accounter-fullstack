import type { VaultAccount } from './api.js';
import { SOURCE_LABELS, type SourceConfig, type SourceType } from './source-types.js';

/** Enough of an identity number to recognise it, and no more of it on the screen. */
const idEnding = (id: string) => `ID ending ${id.slice(-4)}`;

/** Which login of its bank a source is. */
export function loginOf(source: SourceConfig): string {
  switch (source.type) {
    case 'poalim':
    case 'otsar-hahayal':
      return `user code ${source.userCode}`;
    case 'discount':
      return idEnding(source.ID);
    case 'isracard':
    case 'amex':
      return idEnding(source.ownerId);
    case 'cal':
    case 'max':
    case 'leumi':
    case 'payoneer':
      return source.username;
  }
}

/** What to call a source: the nickname the user gave it, or its bank. */
export function sourceName(source: SourceConfig): string {
  return source.nickname || SOURCE_LABELS[source.type];
}

/** The line under a source's name: the bank, when the name is a nickname, and the login. */
export function sourceDetail(source: SourceConfig): string {
  const login = loginOf(source);
  return source.nickname ? `${SOURCE_LABELS[source.type]} · ${login}` : login;
}

/** By bank, then by name, so a source is in the same place on every screen. */
export function sortSources(sources: readonly SourceConfig[]): SourceConfig[] {
  return sources.toSorted(
    (a, b) =>
      SOURCE_LABELS[a.type].localeCompare(SOURCE_LABELS[b.type]) ||
      sourceName(a).localeCompare(sourceName(b)) ||
      a.id.localeCompare(b.id),
  );
}

const CARD_TYPES: ReadonlySet<SourceType> = new Set([
  'isracard',
  'amex',
  'cal',
  'max',
  'otsar-hahayal-credit-card',
  'leumi-credit-card',
]);

/** What to call an account: a card by its last digits, a bank account by its branch and number. */
export function accountName(
  account: Pick<VaultAccount, 'sourceType' | 'accountNumber' | 'branchNumber'>,
): string {
  const { sourceType, accountNumber, branchNumber } = account;
  if (CARD_TYPES.has(sourceType)) return `Card ${accountNumber}`;
  // The number has the branch in it, except in a record from an old vault that keeps them apart.
  if (!branchNumber || accountNumber.startsWith(`${branchNumber}-`)) return accountNumber;
  return `${branchNumber}-${accountNumber}`;
}

/**
 * The vault's record of an account a source listed, by the number the bank gives it. Another login
 * of the same bank may have added it, so its own source is no guide.
 */
export function findAccount(
  accounts: readonly VaultAccount[] | null,
  source: SourceConfig | undefined,
  accountNumber: string,
): VaultAccount | undefined {
  return accounts?.find(
    account =>
      account.accountNumber === accountNumber &&
      // A login's cards are stored as a source type of their own (Leumi, Otsar HaHayal).
      (!source || account.sourceType.startsWith(source.type)),
  );
}
