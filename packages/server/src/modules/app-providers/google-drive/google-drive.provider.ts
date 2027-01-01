import { Inject, Injectable, Scope } from 'graphql-modules';
import { ENVIRONMENT } from '../../../shared/tokens.js';
import type { Environment } from '../../../shared/types/index.js';
import {
  ALLOWED_REMOTE_MIME_TYPES,
  GENERIC_REMOTE_MIME_TYPES,
  MAX_REMOTE_DOCUMENT_BYTES,
  sniffDocumentType,
} from '../../documents/helpers/fetch-remote-document.helper.js';
import {
  fileSchema,
  folderContentSchema,
  type DriveFileContent,
  type DriveFolderContent,
} from './types/folder-content.js';

/**
 * Wall-clock budget for a single Drive exchange (metadata lookup or download).
 *
 * `fetch` has no default timeout, so without this a Drive call that never
 * answers pins the request forever: the caller eventually gives up while the
 * server keeps the operation — and its database client — alive with nothing to
 * show for it. A bounded failure is reportable; a hang is not.
 */
export const DRIVE_FETCH_TIMEOUT_MS = 60_000;

const DRIVE_SHARE_HINT = 'Make sure the file is shared as "Anyone with the link".';
const DRIVE_FOLDER_SHARE_HINT = 'Make sure the folder is shared as "Anyone with the link".';
const MAX_DRIVE_SIZE_MB = MAX_REMOTE_DOCUMENT_BYTES / 1024 / 1024;

class DriveSizeLimitError extends Error {}

function discardBody(response: Response): void {
  void response.body?.cancel().catch(() => {});
}

function overDriveLimit(fileName: string, size?: number): DriveSizeLimitError {
  const sizePart = size === undefined ? 'is over' : `is ${Math.round(size / 1024 / 1024)}MB, over`;
  return new DriveSizeLimitError(
    `Google Drive file="${fileName}" ${sizePart} the ${MAX_DRIVE_SIZE_MB}MB limit. ${DRIVE_SHARE_HINT}`,
  );
}

/** Read the download body, stopping as soon as it exceeds the shared remote-document limit. */
async function readDriveBodyCapped(
  response: Response,
  fileName: string,
): Promise<Uint8Array<ArrayBuffer>> {
  const reader = response.body?.getReader();
  if (!reader) {
    return new Uint8Array(0);
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      total += value.byteLength;
      if (total > MAX_REMOTE_DOCUMENT_BYTES) {
        throw overDriveLimit(fileName);
      }
      chunks.push(value);
    }
  } catch (error) {
    await reader.cancel().catch(() => {});
    if (error instanceof DriveSizeLimitError) {
      throw error;
    }
    throw new Error(
      `Failed reading file from Google Drive for file="${fileName}": ${error instanceof Error ? error.message : String(error)}. ${DRIVE_SHARE_HINT}`,
      { cause: error },
    );
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

/** `fetch` with {@link DRIVE_FETCH_TIMEOUT_MS} enforced, timeout named as such. */
async function fetchWithTimeout(url: URL, what: string): Promise<Response> {
  try {
    return await fetch(url, { signal: AbortSignal.timeout(DRIVE_FETCH_TIMEOUT_MS) });
  } catch (error) {
    if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
      throw new Error(
        `Google Drive did not answer within ${DRIVE_FETCH_TIMEOUT_MS / 1000}s while ${what}`,
        { cause: error },
      );
    }
    throw error;
  }
}

@Injectable({
  scope: Scope.Singleton,
  global: true,
})
export class GoogleDriveProvider {
  private apiKey: string;
  constructor(@Inject(ENVIRONMENT) private env: Environment) {
    this.apiKey = this.env.googleDrive?.driveApiKey ?? '';
  }

  private assertConfigured(): void {
    if (!this.apiKey) {
      throw new Error(
        'Google Drive is not configured: set GOOGLE_DRIVE_API_KEY to use Google Drive uploads',
      );
    }
  }

  private static parseFolderId(folderUrl: string): string {
    let url: URL;
    try {
      url = new URL(folderUrl);
    } catch {
      throw new Error('Invalid Google Drive URL');
    }
    const match = /\/folders\/([^/?#]+)/.exec(url.pathname);
    if (!match) {
      throw new Error('Invalid Google Drive URL');
    }
    try {
      return decodeURIComponent(match[1]);
    } catch {
      throw new Error('Invalid Google Drive URL');
    }
  }

  private buildFolderListUrl(folderId: string, pageToken?: string): URL {
    const query = `'${folderId.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}' in parents and trashed = false`;
    const url = new URL('https://www.googleapis.com/drive/v3/files');
    url.searchParams.set('q', query);
    url.searchParams.set('pageSize', '1000');
    url.searchParams.set('fields', 'nextPageToken,incompleteSearch,files(id,name,mimeType,kind)');
    url.searchParams.set('key', this.apiKey);
    if (pageToken) {
      url.searchParams.set('pageToken', pageToken);
    }
    return url;
  }

  private async fetchFolderContent(folderUrl: string): Promise<DriveFolderContent> {
    const folderId = GoogleDriveProvider.parseFolderId(folderUrl);
    const files: DriveFileContent[] = [];
    let kind: string | undefined;
    let incompleteSearch = false;
    let pageToken: string | undefined;
    const seenTokens = new Set<string>();

    do {
      const url = this.buildFolderListUrl(folderId, pageToken);

      const res = await fetchWithTimeout(url, 'listing a shared folder').catch(err => {
        const message = `Failed fetching data from Google Drive for URL="${folderUrl}": ${err instanceof Error ? err.message : String(err)}`;
        console.error(message);
        throw new Error(message, { cause: err });
      });

      if (!res.ok) {
        discardBody(res);
        throw new Error(
          `Google Drive returned HTTP ${res.status} while listing the shared folder. ${DRIVE_FOLDER_SHARE_HINT}`,
        );
      }

      const jsonResponse = await res.json().catch(err => {
        const message = `Failed parsing response from Google Drive`;
        console.error(`${message}: ${err}`);
        throw new Error(message);
      });

      const parsedResponse = folderContentSchema.safeParse(jsonResponse);
      if (!parsedResponse.success) {
        const message = `Failed to parse response from Google Drive`;
        console.error(message, parsedResponse.error);
        throw new Error(message);
      }

      files.push(...parsedResponse.data.files);
      kind ??= parsedResponse.data.kind;
      incompleteSearch ||= parsedResponse.data.incompleteSearch ?? false;

      const nextPageToken = parsedResponse.data.nextPageToken;
      if (nextPageToken) {
        if (seenTokens.has(nextPageToken)) {
          throw new Error(
            'Google Drive returned the same page token repeatedly while listing the shared folder',
          );
        }
        seenTokens.add(nextPageToken);
      }
      pageToken = nextPageToken;
    } while (pageToken);

    return { files, kind, incompleteSearch };
  }

  private async fetchFile(fileInfo: DriveFileContent): Promise<File> {
    const fileId = fileInfo.id;
    const url = new URL(
      `https://drive.google.com/uc?export=download&id=${encodeURIComponent(fileId)}`,
    );

    // fetch file
    const response = await fetchWithTimeout(url, `downloading "${fileInfo.name}"`).catch(err => {
      const message = `Failed fetching file from Google Drive for file="${fileInfo.name}": ${err instanceof Error ? err.message : String(err)}. ${DRIVE_SHARE_HINT}`;
      console.error(message);
      throw new Error(message, { cause: err });
    });

    if (!response.ok) {
      discardBody(response);
      throw new Error(
        `Google Drive returned HTTP ${response.status} for file="${fileInfo.name}". ${DRIVE_SHARE_HINT}`,
      );
    }

    const responseContentType = (response.headers.get('content-type') ?? '')
      .split(';')[0]
      .trim()
      .toLowerCase();
    const isGenericType = GENERIC_REMOTE_MIME_TYPES.has(responseContentType);
    if (!isGenericType && !ALLOWED_REMOTE_MIME_TYPES.has(responseContentType)) {
      discardBody(response);
      throw new Error(
        `Google Drive returned an unexpected content type "${responseContentType || 'unknown'}" for file="${fileInfo.name}" — expected a PDF or an image. ${DRIVE_SHARE_HINT}`,
      );
    }

    const declaredSize = Number(response.headers.get('content-length') ?? Number.NaN);
    if (Number.isFinite(declaredSize) && declaredSize > MAX_REMOTE_DOCUMENT_BYTES) {
      discardBody(response);
      throw overDriveLimit(fileInfo.name, declaredSize);
    }

    const bytes = await readDriveBodyCapped(response, fileInfo.name);
    if (bytes.byteLength === 0) {
      throw new Error(
        `Google Drive returned an empty file for file="${fileInfo.name}". ${DRIVE_SHARE_HINT}`,
      );
    }

    const sniffed = sniffDocumentType(bytes.subarray(0, 16));
    if (!sniffed) {
      throw new Error(
        `Google Drive returned a file that is not a PDF or a supported image for file="${fileInfo.name}" (content type "${responseContentType || 'unknown'}"). ${DRIVE_SHARE_HINT}`,
      );
    }

    return new File([bytes], fileInfo.name, { type: sniffed });
  }

  private isRelevantFileType(originalMimeType: string): boolean {
    const mimeType = originalMimeType.toLowerCase();
    return mimeType === 'application/pdf' || mimeType.startsWith('image/');
  }

  /**
   * Whether a URL points at a single Google Drive *file* (as opposed to a
   * folder, which {@link fetchFilesFromSharedFolder} handles).
   */
  public static isFileUrl(rawUrl: string): boolean {
    return GoogleDriveProvider.extractFileId(rawUrl) !== null;
  }

  /**
   * Pull the file id out of the several share-link shapes Drive hands out:
   * `/file/d/<id>/view`, `/open?id=<id>`, `/uc?id=<id>`.
   */
  private static extractFileId(rawUrl: string): string | null {
    let url: URL;
    try {
      url = new URL(rawUrl);
    } catch {
      return null;
    }
    const host = url.hostname.toLowerCase();
    if (host !== 'drive.google.com' && host !== 'docs.google.com') {
      return null;
    }
    const pathMatch = /\/(?:file|document|spreadsheets|presentation)\/d\/([^/?#]+)/.exec(
      url.pathname,
    );
    if (pathMatch) {
      return pathMatch[1];
    }
    const idParam = url.searchParams.get('id');
    return idParam && idParam.length > 0 ? idParam : null;
  }

  private async fetchFileMetadata(fileId: string): Promise<DriveFileContent> {
    const url = new URL(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=id,name,mimeType,kind&key=${this.apiKey}`,
    );

    const res = await fetchWithTimeout(url, `reading metadata for id="${fileId}"`).catch(err => {
      const message = `Failed fetching file metadata from Google Drive for id="${fileId}": ${err instanceof Error ? err.message : String(err)}`;
      console.error(message);
      throw new Error(message, { cause: err });
    });

    if (!res.ok) {
      // Almost always "not shared with the API key" rather than "missing".
      throw new Error(
        `Google Drive returned HTTP ${res.status} for file id="${fileId}". Make sure the file is shared with anyone holding the link.`,
      );
    }

    const parsed = fileSchema.safeParse(await res.json().catch(() => null));
    if (!parsed.success) {
      throw new Error(`Failed to parse Google Drive metadata for file id="${fileId}"`);
    }
    return parsed.data;
  }

  /**
   * Fetch a single file from a Drive share link.
   *
   * A share link is not a download link — `/file/d/<id>/view` answers with an
   * HTML page — so the id is resolved through the Drive API for its real name
   * and MIME type before the bytes are pulled.
   */
  public async fetchFileFromUrl(fileUrl: string): Promise<File> {
    this.assertConfigured();
    const fileId = GoogleDriveProvider.extractFileId(fileUrl);
    if (!fileId) {
      throw new Error(`Not a Google Drive file URL: "${fileUrl}"`);
    }
    const metadata = await this.fetchFileMetadata(fileId);
    if (!this.isRelevantFileType(metadata.mimeType)) {
      throw new Error(
        `Unsupported Google Drive file type "${metadata.mimeType}" for file="${metadata.name}" — expected a PDF or an image`,
      );
    }
    return this.fetchFile(metadata);
  }

  public async fetchFilesFromSharedFolder(folderUrl: string): Promise<File[]> {
    this.assertConfigured();
    try {
      const folderData = await this.fetchFolderContent(folderUrl);

      const relevantFiles = folderData.files.filter(file => this.isRelevantFileType(file.mimeType));

      if (!relevantFiles.length) {
        return [];
      }

      const files = await Promise.all(relevantFiles.map(fileInfo => this.fetchFile(fileInfo)));

      return files;
    } catch (e) {
      // Keep the reason in the message: this is the only thing the caller (and
      // the model driving an upload) sees, and "failed" alone is undiagnosable.
      const message = `Failed fetching files from Google Drive: ${e instanceof Error ? e.message : String(e)}`;
      console.error(message);
      throw new Error(message, { cause: e });
    }
  }
}
