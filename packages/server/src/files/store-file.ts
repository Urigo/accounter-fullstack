import { randomUUIDv7 } from 'node:crypto';
import type { CloudinaryProvider } from '../modules/app-providers/cloudinary.js';
import { sniffDocumentType } from '../modules/documents/helpers/fetch-remote-document.helper.js';
import type { Environment } from '../shared/types/index.js';
import { ownStorageOf } from './own-storage.js';
import { storeOnce } from './storage.js';

/** A file that the storage has, and that the list of files has still to get (`addFile`). */
export type StoredContent = {
  /** Its id on the list, when its name in the storage is made from it. */
  id: string | null;
  storage: 'CLOUDINARY' | 'OWN';
  storageKey: string;
  /** At Cloudinary only, and recorded for the version that still reads them: null for our own. */
  fileUrl: string | null;
  imageUrl: string | null;
};

/**
 * What a file is, by its first bytes where they tell. Whoever sends one may call it something else,
 * and a browser is told only this.
 */
export function kindOf(content: Uint8Array, declared: string): string | null {
  return sniffDocumentType(content.subarray(0, 16)) ?? (declared.toLowerCase() || null);
}

/** The name of a file in our own storage, where each business has a folder. */
export function ownKeyOf(ownerId: string, fileId: string): string {
  return `${ownerId}/${fileId}`;
}

/**
 * Puts a file where this server keeps files. Slow, and it needs no database: call it before a
 * transaction opens.
 */
export async function storeContent(
  env: Pick<Environment, 'fileStorage'>,
  cloudinary: () => CloudinaryProvider,
  { file, ownerId }: { file: File | Blob; ownerId: string },
): Promise<StoredContent> {
  const content = new Uint8Array(await file.arrayBuffer());
  const own = ownStorageOf(env);
  if (own) {
    const id = randomUUIDv7();
    const storageKey = ownKeyOf(ownerId, id);
    const contentType = kindOf(content, file.type) ?? 'application/octet-stream';
    if (!(await storeOnce(own, storageKey, content, contentType))) {
      throw new Error('There is a file under this name already');
    }
    return { id, storage: 'OWN', storageKey, fileUrl: null, imageUrl: null };
  }
  const { fileUrl, imageUrl } = await cloudinary().uploadInvoiceToCloudinary(
    `data:${kindOf(content, file.type) ?? ''};base64,${Buffer.from(content).toString('base64')}`,
    ownerId,
  );
  return { id: null, storage: 'CLOUDINARY', storageKey: fileUrl, fileUrl, imageUrl };
}
