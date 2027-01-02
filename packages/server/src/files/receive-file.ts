import { clientInfoOf } from '../auth/client-info.js';
import type { DBProvider } from '../modules/app-providers/db.provider.js';
import { MAX_REMOTE_DOCUMENT_BYTES } from '../modules/documents/helpers/fetch-remote-document.helper.js';
import { addFile } from '../modules/documents/providers/files.provider.js';
import { getLogger, serializeError } from '../observability/log.js';
import type { Environment } from '../shared/types/index.js';
import { UPLOAD_PARAMETER, type FileLinks } from './file-address.js';
import { limitTo } from './find-file.js';
import { ownStorageOf } from './own-storage.js';
import { storeOnce } from './storage.js';
import { kindOf, ownKeyOf } from './store-file.js';

const { log } = getLogger(import.meta.url);

/** What the form around the file may add to its size. */
const FORM_BYTES = 64 * 1024;

const TOO_LARGE = `The file can be up to ${MAX_REMOTE_DOCUMENT_BYTES} bytes.`;

/** The files that arrive right now. Each is whole in memory, so there is one for each address. */
const arriving = new Set<string>();

/**
 * Takes one new file of a business, at an address that `FilesProvider.addressForUpload` has made:
 * from the shell of an AI assistant, say, that has the file and is not signed in. The file is then on
 * the list, and a document can get it. The same file can be sent again, in case the answer got lost.
 *
 * The answers are for a program, so they are JSON and in English.
 */
export async function receiveFile(
  env: Pick<Environment, 'fileStorage'>,
  db: DBProvider,
  uploads: FileLinks,
  request: Request,
  serverContext: unknown,
  fileId: string,
): Promise<Response> {
  const token = new URL(request.url).searchParams.get(UPLOAD_PARAMETER);
  const upload = token ? uploads.read(token, fileId) : null;
  const storage = ownStorageOf(env);
  // Before anything is read: nobody else can make this server hold a large file in its memory.
  if (!upload?.contentType || !storage) {
    return refuse(403, 'This address takes no file, or not any more. Ask for a new one.');
  }
  const length = request.headers.get('content-length');
  if (length === null) {
    return refuse(411, 'Say how large the request is, in a Content-Length header.');
  }
  if (!(Number(length) <= MAX_REMOTE_DOCUMENT_BYTES + FORM_BYTES)) {
    return refuse(413, TOO_LARGE);
  }
  if (arriving.has(fileId)) {
    return refuse(409, 'A file is being sent to this address already.');
  }

  const { businessId, userId, contentType } = upload;
  arriving.add(fileId);
  try {
    const file = await fileIn(request, contentType);
    if (file instanceof Response) {
      return file;
    }
    const storageKey = ownKeyOf(businessId, fileId);
    const content = new Uint8Array(await file.arrayBuffer());
    if (!(await storeOnce(storage, storageKey, content, contentType))) {
      return refuse(409, 'Another file was sent to this address already. Ask for a new one.');
    }
    await db.transaction(async client => {
      await limitTo(client, [businessId]);
      await addFile({ id: fileId, ownerId: businessId, storage: 'OWN', storageKey, file }, client);
    });
    const { ipAddress } = clientInfoOf(request, serverContext);
    log('info', 'file-uploaded', { fileId, businessId, userId, bytes: file.size, ipAddress });
    return answer(201, { contentType, bytes: file.size });
  } catch (error) {
    log('error', 'file-not-received', { fileId, businessId, error: serializeError(error) });
    return refuse(503, 'The file could not be stored. Send it again in a minute.');
  } finally {
    arriving.delete(fileId);
  }
}

/** The file in the form, as what the address was made for. Or the refusal, when it is none. */
async function fileIn(request: Request, contentType: string): Promise<File | Response> {
  const form = await request.formData().catch(() => null);
  const file = form?.get('file');
  if (!file || typeof file === 'string' || file.size === 0) {
    return refuse(400, 'Send the file as multipart/form-data, in a part named "file".');
  }
  if (file.size > MAX_REMOTE_DOCUMENT_BYTES) {
    return refuse(413, TOO_LARGE);
  }
  // Its content, and not the file itself: who read the form has a class of its own for files.
  const content = await file.arrayBuffer();
  return isOfType(new Uint8Array(content), contentType)
    ? new File([content], file.name, { type: contentType })
    : refuse(415, `This is not a file of the type ${contentType}.`);
}

/** By its first bytes: what the program calls it says nothing. */
function isOfType(content: Uint8Array, contentType: string): boolean {
  if (contentType === 'application/pdf') {
    // Some programs put a few bytes before a PDF. Viewers look this far for its beginning.
    return Buffer.from(content.subarray(0, 1024)).includes('%PDF-');
  }
  // HEIC has two names.
  return kindOf(content, '')?.replace('heif', 'heic') === contentType;
}

const refuse = (status: number, message: string) => answer(status, { error: { message } });

function answer(status: number, body: object): Response {
  return Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
}
