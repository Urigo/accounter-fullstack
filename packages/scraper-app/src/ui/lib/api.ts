import type { AccountRecord, Settings } from '../../server/vault.js';
import type {
  BusinessSummary,
  RunRecord,
  VaultChanges,
  VaultStatusResponse,
} from '../../shared/types.js';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/**
 * What to tell the user about a failed request: the server's own sentence when it sent one, else
 * `fallback`. A code such as `vault-locked`, or a bare status, would say nothing to them.
 */
export function errorMessage(error: unknown, fallback: string): string {
  if (!(error instanceof ApiError)) return fallback;
  const isSentence = error.message.includes(' ') && !error.message.startsWith('HTTP ');
  return isSentence ? error.message : fallback;
}

/**
 * Fires `vault-changed` after any request that may have edited the in-memory vault, so the
 * unsaved-changes indicator can refresh without polling.
 */
export const vaultEvents = new EventTarget();

// Every tab shares the one server-side vault session. Tell the others when this tab changes it,
// so their unsaved-changes state doesn't go stale; they receive it as `vault-remote`.
const tabs =
  typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('accounter-vault');
tabs?.addEventListener('message', () => vaultEvents.dispatchEvent(new Event('vault-remote')));
// Node's BroadcastChannel (tests) would otherwise keep the process alive.
(tabs as { unref?(): void } | null)?.unref?.();

const SESSION_ENDPOINTS = new Set([
  '/api/vault/open',
  '/api/vault/create',
  '/api/vault/export',
  '/api/vault/saved',
  '/api/vault/close',
]);

/** Any request that changes the vault session, including opening, saving and closing it. */
function isVaultWrite(url: string, init?: RequestInit): boolean {
  const method = (init?.method ?? 'GET').toUpperCase();
  return method !== 'GET' && url.startsWith('/api/vault/');
}

/** Edits to the vault's contents; session requests update the context directly. */
function mutatesVault(url: string, init?: RequestInit): boolean {
  return isVaultWrite(url, init) && !SESSION_ENDPOINTS.has(url);
}

async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: unknown };
    // A refused field comes back as a reason string; a schema failure as a list of issues, which
    // would read "[object Object]" as a message.
    throw new ApiError(
      res.status,
      typeof body.error === 'string' ? body.error : `HTTP ${res.status}`,
    );
  }
  const data = (await res.json()) as T;
  if (mutatesVault(url, init)) vaultEvents.dispatchEvent(new Event('vault-changed'));
  if (isVaultWrite(url, init)) tabs?.postMessage('vault-changed');
  return data;
}

function postJson<T>(url: string, body?: unknown): Promise<T> {
  return apiFetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  });
}

// ── Vault session ─────────────────────────────────────────────────────────────

export function vaultStatus(): Promise<VaultStatusResponse> {
  return apiFetch('/api/vault/status');
}

export type VaultSessionResponse = { ok: true; sessionId: string };

export function vaultOpen(
  blob: string,
  password: string,
  fileName: string,
): Promise<VaultSessionResponse> {
  return postJson('/api/vault/open', { blob, password, fileName });
}

export function vaultCreate(
  password: string,
  serverUrl: string,
  apiKey: string,
): Promise<VaultSessionResponse> {
  return postJson('/api/vault/create', { password, serverUrl, apiKey });
}

export function vaultChanges(): Promise<VaultChanges> {
  return apiFetch('/api/vault/changes');
}

/** Answers 409 when `sessionId` is no longer the open session (closed or replaced elsewhere). */
export function vaultExport(
  sessionId: string,
): Promise<{ blob: string; revision: number; fileName: string }> {
  return postJson('/api/vault/export', { sessionId });
}

export function vaultMarkSaved(
  sessionId: string,
  revision: number,
  fileName?: string,
): Promise<{ ok: boolean; changes: VaultChanges }> {
  return postJson('/api/vault/saved', { sessionId, revision, fileName });
}

/** Answers 409 `unsaved-changes` unless `discardChanges` is set and the vault has unsaved changes. */
export function vaultClose(sessionId: string, discardChanges = false): Promise<{ ok: boolean }> {
  return postJson('/api/vault/close', { sessionId, discardChanges });
}

// ── Sources ───────────────────────────────────────────────────────────────────

export function getSources<T>(): Promise<T[]> {
  return apiFetch('/api/vault/sources');
}

export function createSource<T>(data: unknown): Promise<T[]> {
  return apiFetch('/api/vault/sources', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
}

export function updateSource<T>(id: string, data: unknown): Promise<T[]> {
  return apiFetch(`/api/vault/sources/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
}

export function deleteSource<T>(id: string): Promise<T[]> {
  return apiFetch(`/api/vault/sources/${id}`, { method: 'DELETE' });
}

export function loadSettings(): Promise<Settings> {
  return apiFetch('/api/vault/settings');
}

export function saveSettings(patch: Partial<Settings>): Promise<Settings> {
  return apiFetch('/api/vault/settings', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
}

/** What `/api/vault/accounts` returns: the stored record plus its source's nickname. */
export type VaultAccount = AccountRecord & { nickname?: string };

export function fetchAccounts(): Promise<VaultAccount[]> {
  return apiFetch('/api/vault/accounts');
}

/** What the user decides about an account: the business it is uploaded to, or to ignore it. */
export type AccountDecision = { status: 'accepted'; businessId: string } | { status: 'ignored' };

export function decideAccount(id: string, decision: AccountDecision): Promise<VaultAccount[]> {
  return apiFetch(`/api/vault/accounts/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(decision),
  });
}

export function deleteAccount(id: string): Promise<VaultAccount[]> {
  return apiFetch(`/api/vault/accounts/${id}`, { method: 'DELETE' });
}

// ── Businesses ────────────────────────────────────────────────────────────────

export function fetchBusinesses(): Promise<BusinessSummary[]> {
  return apiFetch('/api/vault/businesses');
}

/** The error of a business that needs a name from the user: Accounter gave none for its key. */
export const NAME_NEEDED = 'name-needed';

/** Adds the business an API key belongs to. Accounter names it, so `name` is only a fallback. */
export function addBusiness(business: {
  apiKey: string;
  name?: string;
}): Promise<BusinessSummary[]> {
  return postJson('/api/vault/businesses', business);
}

export function updateBusiness(
  id: string,
  patch: { apiKey?: string; name?: string },
): Promise<BusinessSummary[]> {
  return apiFetch(`/api/vault/businesses/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
}

/** Removes a business. The accounts that went to it wait for another choice. */
export function removeBusiness(id: string): Promise<BusinessSummary[]> {
  return apiFetch(`/api/vault/businesses/${id}`, { method: 'DELETE' });
}

export type BusinessCheck = { ok: true; latencyMs: number } | { ok: false; error: string };

/** Asks Accounter whether a business's key still works; the vault also learns its name. */
export function checkBusiness(id: string): Promise<BusinessCheck> {
  return postJson(`/api/vault/businesses/${id}/check`);
}

// ── History ───────────────────────────────────────────────────────────────────

export function getHistory(): Promise<{ records: RunRecord[]; persisted: boolean }> {
  return apiFetch('/api/history');
}
