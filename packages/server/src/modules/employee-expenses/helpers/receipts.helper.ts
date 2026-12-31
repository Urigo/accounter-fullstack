import { createHash } from 'node:crypto';
import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { getLogger, serializeError } from '../../../observability/log.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import {
  getOcrData,
  releaseDbConnectionForExternalWork,
  uploadToCloudinary,
  type OcrData,
} from '../../documents/helpers/upload.helper.js';

const { log } = getLogger(import.meta.url);

/** A photo from a phone is a few MB; a scanned PDF of a long hotel bill can be more. */
export const MAX_RECEIPT_BYTES = 20 * 1024 * 1024;

const RECEIPT_TYPES: ReadonlySet<string> = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/heic',
  'image/heif',
]);

export function assertReceiptFile(file: Pick<File | Blob, 'type' | 'size'>) {
  if (!RECEIPT_TYPES.has(file.type.toLowerCase())) {
    throw new GraphQLError('A receipt must be a photo or a PDF', {
      extensions: { code: 'BAD_USER_INPUT' },
    });
  }
  if (file.size === 0 || file.size > MAX_RECEIPT_BYTES) {
    throw new GraphQLError('A receipt can be up to 20 MB', {
      extensions: { code: 'BAD_USER_INPUT' },
    });
  }
}

export type StoredReceipt = { fileUrl: string; imageUrl: string; hash: string };

/** Stores a receipt. Slow, and outside the database: call it before a transaction opens. */
export async function storeReceipt(
  injector: Injector,
  file: File | Blob,
  ownerId: string,
): Promise<StoredReceipt> {
  assertReceiptFile(file);
  await releaseDbConnectionForExternalWork(injector);
  const [bytes, { fileUrl, imageUrl }] = await Promise.all([
    file.arrayBuffer(),
    uploadToCloudinary(injector, file, ownerId),
  ]);
  return {
    fileUrl,
    imageUrl,
    // tells whether the same file was attached to another expense
    hash: createHash('sha256').update(Buffer.from(bytes)).digest('hex'),
  };
}

/** What a receipt says. The businesses of the owner are kept out of it: an employee may not see them. */
export async function readReceipt(injector: Injector, file: File | Blob): Promise<OcrData> {
  assertReceiptFile(file);
  const { ownerId, locality } = await injector.get(AdminContextProvider).getVerifiedAdminContext();
  try {
    return await getOcrData(injector, file, false, {
      businesses: [],
      owner: { id: ownerId, locality: locality ?? null },
    });
  } catch (error) {
    log('warn', 'receipt-not-read', { error: serializeError(error) });
    throw new GraphQLError('The receipt could not be read, so enter the details yourself', {
      extensions: { code: 'RECEIPT_NOT_READ' },
    });
  }
}
