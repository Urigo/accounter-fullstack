import { getAuthHeaders, refreshAuth } from '../providers/urql.js';
import { apiUrl } from './auth-api.js';
import { API_FETCH_OPTIONS } from './auth-mode.js';

/**
 * Why there is no backup: the server's code (`packages/server/src/backup/backup-plugin.ts`),
 * `UNREACHABLE` when it gave no answer, or `BROKEN_OFF` when not all of the file arrived.
 */
export class BackupError extends Error {
  constructor(
    readonly code: string,
    options?: ErrorOptions,
  ) {
    super(`No backup: ${code}`, options);
    this.name = 'BackupError';
  }
}

/** Downloads the books of a business, as one ZIP file. */
export async function downloadBackup(
  businessId: string,
  { signal, onProgress }: { signal: AbortSignal; onProgress: (receivedBytes: number) => void },
): Promise<Blob> {
  const ask = () =>
    fetch(apiUrl('/backup'), {
      ...API_FETCH_OPTIONS,
      method: 'POST',
      headers: { ...getAuthHeaders({ unscoped: true }), 'content-type': 'application/json' },
      body: JSON.stringify({ businessId }),
      signal,
    }).catch(cause => {
      throw new BackupError('UNREACHABLE', { cause });
    });
  let response = await ask();
  if (response.status === 401) {
    // The session ended while the page was open.
    await refreshAuth();
    response = await ask();
  }
  if (!response.ok || !response.body) {
    const body = (await response.json().catch(() => null)) as { error?: { code?: string } } | null;
    throw new BackupError(body?.error?.code ?? 'UNAVAILABLE');
  }

  let received = 0;
  const counted = response.body.pipeThrough(
    new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
      transform(chunk, controller) {
        received += chunk.length;
        onProgress(received);
        controller.enqueue(chunk);
      },
    }),
  );
  const file = await new Response(counted, {
    headers: { 'content-type': 'application/zip' },
  })
    .blob()
    .catch(cause => {
      throw new BackupError('BROKEN_OFF', { cause });
    });
  // Nobody would notice half a backup before the day they need it.
  if (!(await isWhole(file))) {
    throw new BackupError('BROKEN_OFF');
  }
  return file;
}

/** The last 22 bytes of a ZIP file are a record that is written when all the rest is there. */
async function isWhole(zip: Blob): Promise<boolean> {
  const end = new Uint8Array(await zip.slice(-22).arrayBuffer());
  return [0x50, 0x4b, 0x05, 0x06].every((byte, index) => end[index] === byte);
}
