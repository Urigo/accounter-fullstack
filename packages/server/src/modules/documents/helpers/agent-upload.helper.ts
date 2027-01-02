import { randomUUID } from 'node:crypto';
import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { CloudinaryProvider } from '../../app-providers/cloudinary.js';
import { FilesProvider } from '../providers/files.provider.js';
import { MAX_REMOTE_DOCUMENT_BYTES } from './fetch-remote-document.helper.js';

/**
 * Direct uploads to file storage for callers that hold a file on their own disk, such as an agent
 * with a shell.
 *
 * Sending a file through GraphQL means a multipart request, or for an agent, base64 inside its
 * tool arguments, which costs its context and is capped small. Instead the server signs an address
 * for one new file, the caller posts the file there itself, and then attaches it with
 * `batchUploadDocumentsFromUrls`, which reuses the stored file instead of storing it a second time.
 *
 * Where the server keeps files itself, the address is one of its own (`src/files/receive-file.ts`).
 * Otherwise it is Cloudinary's, and the signature is what scopes the upload:
 * - `public_id` is fixed to `<business id>/agent-uploads/<random id>`, so the file can only land
 *   there, and only the server can sign a path under a business's folder. It starts with the
 *   business id like every other upload (`CloudinaryProvider.uploadInvoiceToCloudinary`).
 * - `overwrite=false` makes the signature good for one file: a second post to the same path does
 *   not replace the first.
 * - `allowed_formats` holds the one format the caller declared, so Cloudinary refuses anything
 *   else (an HTML page, an archive).
 * - `timestamp`: Cloudinary refuses a signature an hour after it was made.
 *
 * At attach time only a path under the caller's own business folder is reused; a path under
 * another business's folder is refused.
 */

/** The storage folder of these uploads, inside the folder of the business that owns the file. */
export const AGENT_UPLOAD_FOLDER = 'agent-uploads';

/** Tag set on every such upload, so files that were never attached can be found and removed. */
export const AGENT_UPLOAD_TAG = 'accounter-agent-upload';

/** How long Cloudinary accepts a signed upload after its timestamp. Fixed by Cloudinary. */
export const AGENT_UPLOAD_TTL_SECONDS = 60 * 60;

/** Largest file accepted when the upload is attached (the remote-document limit). */
export const AGENT_UPLOAD_MAX_BYTES = MAX_REMOTE_DOCUMENT_BYTES;

const CLOUDINARY_API_ORIGIN = 'https://api.cloudinary.com';
const CLOUDINARY_DELIVERY_HOST = 'res.cloudinary.com';

type UploadFormat = {
  /** What Cloudinary stores the file as, and the extension it is delivered under. */
  format: string;
  /** What `allowed_formats` lets through. */
  allowed: string[];
};

/**
 * Content types that can be uploaded this way, and the Cloudinary format each must be. The same
 * documents the URL upload accepts: PDF and the common image types. Cloudinary keeps all of them as
 * the `image` resource type, PDF included.
 */
const UPLOAD_FORMATS: Record<string, UploadFormat> = {
  'application/pdf': { format: 'pdf', allowed: ['pdf'] },
  'image/png': { format: 'png', allowed: ['png'] },
  'image/jpeg': { format: 'jpg', allowed: ['jpg', 'jpeg'] },
  'image/jpg': { format: 'jpg', allowed: ['jpg', 'jpeg'] },
  'image/webp': { format: 'webp', allowed: ['webp'] },
  'image/heic': { format: 'heic', allowed: ['heic'] },
  'image/tiff': { format: 'tiff', allowed: ['tiff', 'tif'] },
};

/** The content types {@link buildAgentUploadTarget} accepts, for messages and descriptions. */
export const AGENT_UPLOAD_CONTENT_TYPES = Object.keys(UPLOAD_FORMATS);

const DELIVERY_FORMATS = new Set(Object.values(UPLOAD_FORMATS).map(({ format }) => format));

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

/** Thrown for input the caller can fix; the message says how. */
export class AgentUploadError extends Error {}

export type AgentUploadAccount = {
  cloudName: string;
  apiKey: string;
  /** Signs upload parameters with the account's API secret (Cloudinary's `api_sign_request`). */
  sign: (params: Record<string, string | number>) => string;
};

export type AgentUploadTarget = {
  uploadUrl: string;
  fields: Array<{ name: string; value: string }>;
  fileUrl: string;
  expiresAt: Date;
  maxBytes: number;
  curlCommand: string;
};

/** The type a file is uploaded as, and its format. Throws for one that cannot be uploaded. */
export function uploadTypeOf(contentType: string): { type: string } & UploadFormat {
  const type = contentType.split(';')[0]!.trim().toLowerCase();
  const format = UPLOAD_FORMATS[type];
  if (!format) {
    throw new AgentUploadError(
      `Unsupported content type "${contentType}". Upload a PDF or an image: ${AGENT_UPLOAD_CONTENT_TYPES.join(', ')}`,
    );
  }
  return { type: type.replace('jpg', 'jpeg'), ...format };
}

/** The stored file's address: fixed by the signed path and format, so known before the upload. */
function deliveryUrl(cloudName: string, publicId: string, format: string): string {
  return `https://${CLOUDINARY_DELIVERY_HOST}/${cloudName}/image/upload/${publicId}.${format}`;
}

/** Quote a value for a POSIX shell: single quotes, each inner `'` closed, escaped and reopened. */
function shellQuote(value: string): string {
  return `'${value.replaceAll("'", `'\\''`)}'`;
}

/** What the caller needs to know to send the file, with a command that does it. */
function targetOf({
  format,
  filePath,
  ...target
}: Pick<AgentUploadTarget, 'uploadUrl' | 'fields' | 'fileUrl' | 'expiresAt'> & {
  format: string;
  /** Local path of the file, used only to fill in the curl command. */
  filePath?: string | null;
}): AgentUploadTarget {
  // curl reads `file=@"…"` with the name in double quotes, so a `;` or `,` in it stays part of
  // the name; inside them `"` and `\` are escaped.
  const path = filePath?.trim() || `/path/to/document.${format}`;
  const curlPath = path.replaceAll('\\', '\\\\').replaceAll('"', '\\"');
  const curlCommand = [
    `curl -sS -X POST ${shellQuote(target.uploadUrl)}`,
    `-F ${shellQuote(`file=@"${curlPath}"`)}`,
    ...target.fields.map(({ name, value }) => `--form-string ${shellQuote(`${name}=${value}`)}`),
  ].join(' \\\n  ');
  return { ...target, maxBytes: AGENT_UPLOAD_MAX_BYTES, curlCommand };
}

/** An upload to this server itself. The address carries the signature, so the form has no fields. */
export function buildOwnUploadTarget({
  address,
  contentType,
  filePath,
}: {
  /** From `FilesProvider.addressForUpload`. */
  address: Pick<AgentUploadTarget, 'uploadUrl' | 'fileUrl' | 'expiresAt'>;
  contentType: string;
  filePath?: string | null;
}): AgentUploadTarget {
  const { format } = uploadTypeOf(contentType);
  return targetOf({ ...address, fields: [], format, filePath });
}

export function buildAgentUploadTarget({
  account,
  businessId,
  contentType,
  filePath,
  now = new Date(),
  uploadId = randomUUID(),
}: {
  account: AgentUploadAccount;
  /** The business the file is uploaded for: the request's write-target business. */
  businessId: string;
  contentType: string;
  /** Local path of the file, used only to fill in the curl command. */
  filePath?: string | null;
  now?: Date;
  uploadId?: string;
}): AgentUploadTarget {
  const uploadFormat = uploadTypeOf(contentType);
  if (!new RegExp(`^${UUID}$`).test(businessId)) {
    throw new Error('Upload target needs a business id');
  }

  const timestamp = Math.floor(now.getTime() / 1000);
  const publicId = `${businessId}/${AGENT_UPLOAD_FOLDER}/${uploadId}`;
  const signed: Record<string, string | number> = {
    allowed_formats: uploadFormat.allowed.join(','),
    overwrite: 'false',
    public_id: publicId,
    tags: AGENT_UPLOAD_TAG,
    timestamp,
  };
  const signature = account.sign(signed);

  const fields = [
    { name: 'api_key', value: account.apiKey },
    ...Object.entries(signed).map(([name, value]) => ({ name, value: String(value) })),
    { name: 'signature', value: signature },
  ];
  return targetOf({
    uploadUrl: `${CLOUDINARY_API_ORIGIN}/v1_1/${account.cloudName}/image/upload`,
    fields,
    fileUrl: deliveryUrl(account.cloudName, publicId, uploadFormat.format),
    expiresAt: new Date((timestamp + AGENT_UPLOAD_TTL_SECONDS) * 1000),
    format: uploadFormat.format,
    filePath,
  });
}

export type AgentUploadUrlCheck =
  /** Not a direct upload of this deployment: fetch it like any other URL. */
  | { kind: 'other' }
  /** The caller's own upload: attach the stored file at `fileUrl`, without storing it again. */
  | { kind: 'own'; fileUrl: string }
  | { kind: 'refused'; reason: string };

/**
 * Decide what an attach request may do with a URL. Any URL on this deployment's Cloudinary account
 * whose path reaches into a direct-upload folder must be exactly a stored upload of the caller's
 * own business (no transformation, no other folder); everything else in such a folder is refused,
 * so neither another business's upload nor a transformed copy of it is fetched.
 */
export function checkAgentUploadUrl(
  rawUrl: string,
  { cloudName, businessId }: { cloudName?: string | null; businessId: string },
): AgentUploadUrlCheck {
  if (!cloudName || !URL.canParse(rawUrl)) {
    return { kind: 'other' };
  }
  const url = new URL(rawUrl);
  if (url.hostname.toLowerCase() !== CLOUDINARY_DELIVERY_HOST) {
    return { kind: 'other' };
  }
  const [, account] = url.pathname.split('/');
  if (account !== cloudName) {
    return { kind: 'other' };
  }
  let decodedPath = url.pathname;
  try {
    decodedPath = decodeURIComponent(url.pathname);
  } catch {
    // A stray `%`: judged on the raw path, which the strict match below then refuses.
  }
  if (!url.pathname.includes(AGENT_UPLOAD_FOLDER) && !decodedPath.includes(AGENT_UPLOAD_FOLDER)) {
    return { kind: 'other' };
  }

  const match = new RegExp(
    `^/[^/]+/image/upload/(?:v\\d+/)?(${UUID})/${AGENT_UPLOAD_FOLDER}/(${UUID})\\.([a-z]+)$`,
  ).exec(url.pathname);
  if (!match || (url.protocol !== 'https:' && url.protocol !== 'http:')) {
    return {
      kind: 'refused',
      reason:
        'Not the address of an uploaded file. Pass the fileUrl that createDocumentUploadTarget returned, unchanged',
    };
  }
  const [, owner, uploadId, format] = match;
  if (owner !== businessId.toLowerCase()) {
    return {
      kind: 'refused',
      reason: 'This file was uploaded for another business, and cannot be attached here',
    };
  }
  if (!DELIVERY_FORMATS.has(format!)) {
    return {
      kind: 'refused',
      reason:
        'Not the address of an uploaded file. Pass the fileUrl that createDocumentUploadTarget returned, unchanged',
    };
  }
  return {
    kind: 'own',
    fileUrl: deliveryUrl(cloudName, `${owner}/${AGENT_UPLOAD_FOLDER}/${uploadId}`, format!),
  };
}

/**
 * Refuses the address of a file that is in Accounter where a document only takes a link. The document
 * would have no file of its own, and an upload would be on no list of files.
 */
export function refuseUploadedFiles(
  injector: Injector,
  addresses: ReadonlyArray<URL | string | null | undefined>,
): void {
  for (const address of addresses) {
    if (!address) {
      continue;
    }
    const { cloudName } = injector.get(CloudinaryProvider);
    // No business has this id, so an upload of any business is refused.
    const upload = checkAgentUploadUrl(address.toString(), { cloudName, businessId: '' });
    if (upload.kind !== 'other' || injector.get(FilesProvider).fileIdIn(address.toString())) {
      throw new GraphQLError(
        'This is the address of a file in Accounter, not a link to one elsewhere. Upload the file itself, or attach its address with batchUploadDocumentsFromUrls.',
      );
    }
  }
}
