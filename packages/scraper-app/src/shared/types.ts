/** What a source stored in one business in a run. */
export type BusinessTotals = {
  /** The vault's id for the business (`Business.id`), not Accounter's. */
  id: string;
  /** Its name at the time, so a kept record still reads after the business is renamed or gone. */
  name: string;
  inserted: number;
  skipped: number;
};

export type SourceRunRecord = {
  sourceId: string;
  nickname: string;
  sourceType: string;
  status: 'done' | 'error' | 'blocked';
  inserted: number;
  skipped: number;
  /** Per business. Missing on runs from before accounts could go to different businesses. */
  businesses?: BusinessTotals[];
  error?: string;
  blockedAccounts?: string[];
};

export type RunRecord = {
  id: string;
  startedAt: string; // ISO string for JSON serialization
  completedAt: string;
  totalInserted: number;
  totalSkipped: number;
  errorCount: number;
  sources: SourceRunRecord[];
};

/** A business as the app lists it. Its API key stays on the server. */
export type BusinessSummary = {
  id: string;
  /** What to call it, also before Accounter named it. */
  name: string;
  /** Its id in Accounter, once known. */
  accounterId?: string;
  /** The end of its API key, to tell two keys apart. */
  keyHint: string;
};

/** One difference between the in-memory vault and the last saved (or opened) vault file. */
export type VaultChangeItem = {
  section: 'sources' | 'accounts' | 'businesses' | 'settings';
  kind: 'added' | 'removed' | 'edited';
  /** Source id, account record id, business id, or settings key. */
  id: string;
  /** Source type for `sources` items, or the owning source's type for `accounts` items. */
  sourceType?: string;
  /** Human label: source nickname, account number, business, or settings key. Never a secret. */
  label: string;
};

export type VaultChanges = {
  /** The session holds changes the vault file does not have. */
  dirty: boolean;
  /** A newly created vault that has never been saved to a file. */
  neverSaved: boolean;
  items: VaultChangeItem[];
};

export type VaultStatusResponse =
  | { state: 'empty' }
  | {
      state: 'unlocked';
      sessionId: string;
      origin: 'new' | 'opened';
      fileName: string;
      changes: VaultChanges;
    };
