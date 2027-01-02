import { StorageError } from './storage.js';

/** How long a storage has to begin its answer. */
const ANSWER_TIMEOUT_MS = 30_000;

/** How long a download may take, so that a reader who stopped reading does not hold it for ever. */
const DOWNLOAD_TIMEOUT_MS = 10 * 60_000;

/** Asks a storage for a file. `signal` ends the download too, and not only the wait for its start. */
export async function download(
  address: string | URL,
  {
    headers,
    signal,
    fetchImpl = fetch,
  }: { headers?: Record<string, string>; signal?: AbortSignal; fetchImpl?: typeof fetch },
): Promise<Response> {
  const ended = new AbortController();
  const end = () => ended.abort();
  const timer = setTimeout(end, ANSWER_TIMEOUT_MS);
  const signals = signal ? [signal, ended.signal] : [ended.signal];
  let response: Response;
  try {
    response = await fetchImpl(address, {
      headers,
      redirect: 'error',
      signal: AbortSignal.any(signals),
    });
  } catch (cause) {
    throw new StorageError('The file storage did not answer', { cause });
  } finally {
    clearTimeout(timer);
  }
  // By then it is over, or stuck.
  setTimeout(end, DOWNLOAD_TIMEOUT_MS).unref();
  return response;
}
