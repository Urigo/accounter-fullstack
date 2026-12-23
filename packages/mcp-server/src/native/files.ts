import { ToolInputError } from '../errors/taxonomy.js';
import type { UploadFile } from '../upstream/graphql-client.js';

/**
 * Files inside GraphQL variables.
 *
 * A variable of the `Upload` type cannot be written in JSON, so a file is sent as a marker in its
 * place:
 *
 *     { "documents": [{ "file": { "$file": { "name": "invoice.pdf", "type": "application/pdf", "base64": "…" } } }] }
 *
 * The marker is taken out of the variables and the bytes travel as a part of a GraphQL multipart
 * request, which is how the server receives any upload.
 *
 * The limits are those of the transport, not of Accounter: the bytes pass through the model's
 * context and the MCP request body, both of which are small. A larger file belongs in a URL the
 * server fetches itself (the schema has mutations that take one), or, for a model with a shell,
 * in a direct upload: `createDocumentUploadTarget` returns a signed upload the model runs with curl,
 * and the stored file is then attached by URL. The bytes never enter the conversation.
 */

export const FILE_MARKER = '$file';
export const MAX_FILES_PER_CALL = 10;
export const MAX_FILE_BYTES = 256 * 1024;
export const MAX_TOTAL_FILE_BYTES = 512 * 1024;

/** Where a file goes that is too large, or too costly, to send inline. */
export const LARGE_FILE_ADVICE =
  'With a shell, upload a file from disk instead: createDocumentUploadTarget returns a curl command, ' +
  'and its fileUrl then attaches the file through batchUploadDocumentsFromUrls. ' +
  'Otherwise use a mutation that takes a URL, so the server fetches the file itself.';

export interface ExtractedFiles {
  /** The variables with every marker replaced by `null`, as the multipart spec asks. */
  variables: Record<string, unknown>;
  files: UploadFile[];
}

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

export function extractFiles(variables: Record<string, unknown>): ExtractedFiles {
  const files: UploadFile[] = [];
  let total = 0;

  const walk = (value: unknown, path: string): unknown => {
    if (Array.isArray(value)) {
      return value.map((item, index) => walk(item, `${path}.${index}`));
    }
    if (typeof value !== 'object' || value === null) {
      return value;
    }
    const record = value as Record<string, unknown>;
    if (FILE_MARKER in record) {
      if (Object.keys(record).length !== 1) {
        throw new ToolInputError(
          `${path}: an object with "${FILE_MARKER}" must have no other key. Put the file where the Upload value goes.`,
        );
      }
      const file = readMarker(record[FILE_MARKER], path);
      total += file.content.byteLength;
      if (files.length >= MAX_FILES_PER_CALL) {
        throw new ToolInputError(`At most ${MAX_FILES_PER_CALL} files per call.`);
      }
      if (total > MAX_TOTAL_FILE_BYTES) {
        throw new ToolInputError(
          `The files of this call add up to more than ${kb(MAX_TOTAL_FILE_BYTES)}. Send fewer per call. ${LARGE_FILE_ADVICE}`,
        );
      }
      files.push({ ...file, variablePath: path });
      return null;
    }
    return Object.fromEntries(
      Object.entries(record).map(([key, child]) => [key, walk(child, `${path}.${key}`)]),
    );
  };

  return { variables: walk(variables, 'variables') as Record<string, unknown>, files };
}

function readMarker(marker: unknown, path: string): Omit<UploadFile, 'variablePath'> {
  const record =
    typeof marker === 'object' && marker !== null ? (marker as Record<string, unknown>) : {};
  const { name, type, base64 } = record;
  if (typeof name !== 'string' || !name.trim() || typeof base64 !== 'string') {
    throw new ToolInputError(
      `${path}: "${FILE_MARKER}" takes { "name": "invoice.pdf", "type": "application/pdf", "base64": "…" }.`,
    );
  }
  const compact = base64.replace(/\s+/g, '');
  if (!compact || compact.length % 4 === 1 || !BASE64.test(compact)) {
    throw new ToolInputError(`${path}: "base64" is not valid base64.`);
  }
  const content = Buffer.from(compact, 'base64');
  if (content.byteLength > MAX_FILE_BYTES) {
    throw new ToolInputError(
      `${path}: "${name}" is ${kb(content.byteLength)}, over the ${kb(MAX_FILE_BYTES)} a file sent through a tool call may be. ` +
        `Do not shrink or re-encode it: a stored document must keep its original quality. ${LARGE_FILE_ADVICE}`,
    );
  }
  return {
    filename: name.trim().slice(0, 255),
    contentType: typeof type === 'string' && type.trim() ? type.trim() : 'application/octet-stream',
    content,
  };
}

/** Rounded up, so a file just over a limit is never reported as the size of the limit. */
function kb(bytes: number): string {
  return `${Math.ceil(bytes / 1024)}KB`;
}
