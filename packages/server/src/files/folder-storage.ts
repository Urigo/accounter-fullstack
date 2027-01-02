import { randomUUID } from 'node:crypto';
import { access, link, mkdir, open, rm, writeFile, type FileHandle } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import { StorageError, type FileStorage, type OpenedFile } from './storage.js';

/**
 * Files in a folder of this machine: for development, and for whoever runs Accounter on a single
 * server and backs the folder up.
 *
 * The folder has to be there. It is never made here: when it is missing, its disk is, and the files
 * are not gone.
 */
export class FolderStorage implements FileStorage {
  readonly #folder: string;

  constructor(folder: string) {
    this.#folder = resolve(folder);
  }

  async store(key: string, content: Uint8Array): Promise<boolean> {
    const path = this.#pathOf(key);
    await this.#mustBeThere();
    await mkdir(dirname(path), { recursive: true, mode: 0o700 });
    // It gets its name once it is whole: nobody opens a part of it, also not after a full disk.
    const part = `${path}.${randomUUID()}.part`;
    try {
      await writeFile(part, content, { mode: 0o600, flush: true });
      // Fails when there is a file of this name.
      await link(part, path);
      await flush(dirname(path));
      return true;
    } catch (error) {
      if (codeOf(error) === 'EEXIST') {
        return false;
      }
      throw error;
    } finally {
      await rm(part, { force: true });
    }
  }

  async open(key: string, { signal }: { signal?: AbortSignal } = {}): Promise<OpenedFile | null> {
    const path = this.#pathOf(key);
    let file: FileHandle;
    try {
      file = await open(path);
    } catch (error) {
      if (codeOf(error) !== 'ENOENT') {
        throw error;
      }
      await this.#mustBeThere();
      return null;
    }
    try {
      const { size } = await file.stat();
      // It closes the file by itself, whatever becomes of it. `readableWebStream` leaves it open after
      // a failed read, and Node ends the process when it comes across such a file.
      const body = Readable.toWeb(file.createReadStream({ signal }));
      return { body: body as ReadableStream<Uint8Array>, size };
    } catch (error) {
      await file.close();
      throw error;
    }
  }

  async #mustBeThere(): Promise<void> {
    try {
      await access(this.#folder);
    } catch (cause) {
      throw new StorageError('The folder for the files is not there', { cause });
    }
  }

  #pathOf(key: string): string {
    const path = join(this.#folder, key);
    const inside = relative(this.#folder, path);
    if (!inside || inside === '..' || inside.startsWith(`..${sep}`)) {
      throw new Error('The name of the file leads out of its folder');
    }
    return path;
  }
}

/** So that a new name in the folder is on the disk, too. Otherwise a power cut can take it away. */
async function flush(path: string): Promise<void> {
  const folder = await open(path);
  try {
    await folder.sync();
  } finally {
    await folder.close();
  }
}

function codeOf(error: unknown): string | undefined {
  return (error as NodeJS.ErrnoException).code;
}
