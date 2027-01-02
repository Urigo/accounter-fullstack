/** A file on its way out of the storage. */
export type OpenedFile = {
  body: ReadableStream<Uint8Array>;
  /** In bytes, when the storage says so. */
  size: number | null;
};

/** A file, or a picture of one of its pages, and what it is. */
export type OpenedContent = OpenedFile & { contentType: string };

/**
 * A place where Accounter keeps files. Nothing in it is ever replaced or deleted: books are kept for
 * seven years. So the server needs no right to do either, and should have none.
 */
export type FileStorage = {
  /** Keeps a new file under `key`. False when there is one under it already, which stays. */
  store(key: string, content: Uint8Array, contentType: string): Promise<boolean>;
  /** Null when there is no such file. `signal` ends the download too. */
  open(key: string, options?: { signal?: AbortSignal }): Promise<OpenedFile | null>;
};

/** The storage did not answer, or not with the file. Trying again may help. */
export class StorageError extends Error {
  override name = 'StorageError';
}

/**
 * Stores a file under a key that is its own. False when another file is there.
 *
 * An earlier attempt may have stored it without anybody hearing of it: the answer got lost, or the
 * server ended just then. So what is there is compared, and the same file is as good as stored.
 */
export async function storeOnce(
  storage: FileStorage,
  key: string,
  content: Uint8Array,
  contentType: string,
): Promise<boolean> {
  if (await storage.store(key, content, contentType)) {
    return true;
  }
  const there = await storage.open(key);
  return !!there && Buffer.from(await new Response(there.body).arrayBuffer()).equals(content);
}
