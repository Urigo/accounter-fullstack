import { download } from './download.js';
import { StorageError, type FileStorage, type OpenedFile } from './storage.js';

/** The version of the storage's interface that is spoken here. */
const API_VERSION = '2024-11-04';
const TOKEN_RESOURCE = 'https://storage.azure.com/';
/** A token is replaced this long before it ends. */
const TOKEN_MARGIN_MS = 5 * 60_000;
const TOKEN_TIMEOUT_MS = 10_000;
const STORE_TIMEOUT_MS = 120_000;

/** Where Azure hands this server tokens of its own identity. It sets both for the server. */
export type IdentityEndpoint = { url: string; header: string };

/**
 * Files in a container of Azure Blob Storage.
 *
 * The server shows who it is with its managed identity, so there is no key to keep or to lose. It
 * needs two rights on the container: to read a blob, and to add one. Without the right to write,
 * Azure lets nothing replace a file that is there.
 */
export class AzureStorage implements FileStorage {
  readonly #container: URL;
  readonly #identity: IdentityEndpoint;
  readonly #fetch: typeof fetch;
  #token: { value: string; until: number } | null = null;
  #asking: Promise<string> | null = null;

  /** `container` is its address: `https://<account>.blob.core.windows.net/<container>` */
  constructor(container: string, identity: IdentityEndpoint, fetchImpl: typeof fetch = fetch) {
    this.#container = new URL(container.endsWith('/') ? container : `${container}/`);
    this.#identity = identity;
    this.#fetch = fetchImpl;
  }

  async store(key: string, content: Uint8Array, contentType: string): Promise<boolean> {
    for (let attempt = 1; ; attempt++) {
      const status = await this.#put(key, content, contentType);
      if (status === 201) {
        return true;
      }
      const isRefusal = status !== null && status < 500;
      // How Azure refuses to replace a file depends on the rights and the rules of the container.
      if (isRefusal && (await this.#has(key))) {
        return false;
      }
      if (isRefusal || attempt === 2) {
        throw new StorageError(`The file could not be stored: ${said(status)}`);
      }
    }
  }

  async open(key: string, { signal }: { signal?: AbortSignal } = {}): Promise<OpenedFile | null> {
    const response = await download(this.#addressOf(key), {
      headers: await this.#headers(),
      signal,
      fetchImpl: this.#fetch,
    });
    if (response.ok && response.body) {
      const size = response.headers.get('content-length');
      return { body: response.body, size: size === null ? null : Number(size) };
    }
    await response.body?.cancel();
    // Without its container, the files are not gone.
    const hasContainer = response.headers.get('x-ms-error-code') !== 'ContainerNotFound';
    if (response.status === 404 && hasContainer) {
      return null;
    }
    throw new StorageError(`The file could not be read: ${said(response.status)}`);
  }

  /** The status of the answer, or null when there was none. */
  async #put(key: string, content: Uint8Array, contentType: string): Promise<number | null> {
    const headers = {
      ...(await this.#headers()),
      'content-type': contentType,
      'x-ms-blob-type': 'BlockBlob',
      // Only when nothing is there.
      'if-none-match': '*',
    };
    try {
      const response = await this.#fetch(this.#addressOf(key), {
        method: 'PUT',
        body: content as Uint8Array<ArrayBuffer>,
        headers,
        redirect: 'error',
        signal: AbortSignal.timeout(STORE_TIMEOUT_MS),
      });
      await response.body?.cancel();
      return response.status;
    } catch {
      return null;
    }
  }

  async #has(key: string): Promise<boolean> {
    const file = await this.open(key).catch(() => null);
    await file?.body.cancel();
    return file !== null;
  }

  #addressOf(key: string): URL {
    return new URL(key.split('/').map(encodeURIComponent).join('/'), this.#container);
  }

  async #headers(): Promise<Record<string, string>> {
    return {
      authorization: `Bearer ${await this.#currentToken()}`,
      'x-ms-version': API_VERSION,
      'x-ms-date': new Date().toUTCString(),
    };
  }

  #currentToken(): string | Promise<string> {
    if (this.#token && this.#token.until - TOKEN_MARGIN_MS > Date.now()) {
      return this.#token.value;
    }
    // Requests that come at the same time wait for the same token.
    this.#asking ??= this.#newToken().finally(() => {
      this.#asking = null;
    });
    return this.#asking;
  }

  async #newToken(): Promise<string> {
    const address = new URL(this.#identity.url);
    address.searchParams.set('resource', TOKEN_RESOURCE);
    address.searchParams.set('api-version', '2019-08-01');
    try {
      const response = await this.#fetch(address, {
        headers: { 'x-identity-header': this.#identity.header },
        signal: AbortSignal.timeout(TOKEN_TIMEOUT_MS),
      });
      if (!response.ok) {
        await response.body?.cancel();
        throw new Error(`HTTP ${response.status}`);
      }
      const answer = (await response.json()) as { access_token?: unknown; expires_on?: unknown };
      const until = Number(answer.expires_on) * 1000;
      if (typeof answer.access_token !== 'string' || !(until > Date.now())) {
        throw new Error('the answer holds no token');
      }
      this.#token = { value: answer.access_token, until };
      return this.#token.value;
    } catch (error) {
      throw new StorageError("This server's identity could not be shown to the storage", {
        cause: error,
      });
    }
  }
}

function said(status: number | null): string {
  return status === null ? 'the storage did not answer' : `the storage answered ${status}`;
}
