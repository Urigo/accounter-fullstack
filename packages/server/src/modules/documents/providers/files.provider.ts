import { Buffer } from 'node:buffer';
import { createHash, randomUUIDv7 } from 'node:crypto';
import { GraphQLError } from 'graphql';
import { CONTEXT, Inject, Injectable, Optional, Scope } from 'graphql-modules';
import { sql, type IDatabaseConnection } from '@pgtyped/runtime';
import { clientInfoOf } from '../../../auth/client-info.js';
import {
  FileLinks,
  LINK_PARAMETER,
  pathOf,
  readPath,
  UPLOAD_PARAMETER,
} from '../../../files/file-address.js';
import { fileAccessOf } from '../../../files/find-file.js';
import { openFile } from '../../../files/open-file.js';
import { drawPage, type DrawnPage } from '../../../files/page-pictures.js';
import { kindOf, type StoredContent } from '../../../files/store-file.js';
import { getLogger } from '../../../observability/log.js';
import type { RawAuth } from '../../../plugins/auth-plugin.js';
import { ENVIRONMENT, RAW_AUTH } from '../../../shared/tokens.js';
import type { Environment } from '../../../shared/types/index.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { AuthContextProvider } from '../../auth/providers/auth-context.provider.js';
import { storedFileAddress } from '../helpers/stored-file-address.helper.js';
import type { IFindMovedFileQuery, IGetFileQuery, IInsertFileQuery } from '../types.js';

const { log } = getLogger(import.meta.url);

// A file can be stored once and attached twice, which is then the same file.
const insertFile = sql<IInsertFileQuery>`
  INSERT INTO accounter_schema.files (
    id, owner_id, storage, storage_key, name, content_type, size_bytes, sha256
  )
  VALUES (
    COALESCE($id, uuidv7()), $ownerId!, $storage!, $storageKey!, $name, $contentType, $sizeBytes,
    $sha256
  )
  ON CONFLICT (owner_id, storage, storage_key) DO UPDATE SET storage_key = EXCLUDED.storage_key
  RETURNING id;`;

const findMovedFile = sql<IFindMovedFileQuery>`
  SELECT id
  FROM accounter_schema.files
  WHERE owner_id = $ownerId! AND moved_from = $address!
  ORDER BY id
  LIMIT 1;`;

const getFile = sql<IGetFileQuery>`
  SELECT id, owner_id, storage, storage_key, name, content_type
  FROM accounter_schema.files
  WHERE id = $fileId!;`;

/** How long a link works that opens a file without signing in. */
const LINK_LIFETIME_MS = 10 * 60_000;
const DEV_LINK_LIFETIME_MS = 24 * 60 * 60_000;

/** How long an address takes a file, as long as Cloudinary's do. */
const UPLOAD_LIFETIME_MS = 60 * 60_000;

type NewFile = Pick<StoredContent, 'id' | 'storage' | 'storageKey'> & {
  ownerId: string;
  /** The file itself, as it was stored; absent when only the storage has read it. */
  file?: File | Blob;
};

/** A file that is on the list already. */
export type ListedFile = Pick<StoredContent, 'storage' | 'storageKey'> & {
  id: string;
  ownerId: string;
  /** Reads it from the storage. That needs no database, and can take a while. */
  load: () => Promise<File>;
  /** A picture of one of its pages, for the server itself to read. As slow, and needs none either. */
  draw: (page: number) => Promise<DrawnPage | null>;
};

/** Enough to read an A4 page. A picture for people is larger. */
const READING_DPI = 150;

const LONGEST_NAME = 150;

/** What somebody called the file, as it can be stored and put in a header. */
function nameOf(file: File | Blob | undefined): string | null {
  const given = file && 'name' in file ? file.name : '';
  // A form sends a quotation mark and a line break like this, and its reader does not turn them back.
  const name = given.replace(/%(22|0A|0D)/g, decodeURIComponent).replace(/\p{Cc}/gu, '');
  return name.trim().slice(0, LONGEST_NAME).toWellFormed() || null;
}

/** Puts a file that is in the storage on the list of its business, and returns its id. */
export async function addFile(
  { id, ownerId, storage, storageKey, file }: NewFile,
  db: IDatabaseConnection,
): Promise<string> {
  const content = file && Buffer.from(await file.arrayBuffer());
  const [added] = await insertFile.run(
    {
      id,
      ownerId,
      storage,
      storageKey,
      name: nameOf(file),
      contentType: content ? kindOf(content, file.type) : null,
      sizeBytes: content?.length ?? null,
      sha256: content ? createHash('sha256').update(content).digest('hex') : null,
    },
    db,
  );
  if (!added) {
    throw new Error('The file could not be added to the list of files');
  }
  return added.id;
}

/**
 * The files that Accounter keeps, and the addresses at which the server opens them
 * (`src/files/files-plugin.ts`).
 */
@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class FilesProvider {
  private readonly links: FileLinks;
  private readonly uploads: FileLinks;

  constructor(
    private db: TenantAwareDBClient,
    @Inject(ENVIRONMENT) private env: Environment,
    @Inject(RAW_AUTH) private rawAuth: RawAuth,
    private auth: AuthContextProvider,
    // Optional: absent when the provider is built directly (tests, scripts).
    @Optional()
    @Inject(CONTEXT)
    private context?: GraphQLModules.GlobalContext & { request?: Request },
  ) {
    this.links = new FileLinks(env.credentialsEncryptionKey);
    this.uploads = new FileLinks(env.credentialsEncryptionKey, 'upload');
  }

  /**
   * Call it as soon as the storage has the file, not with the document it is for: then the list has
   * every file there is, also one whose document was never saved.
   */
  public add(file: NewFile): Promise<string> {
    return addFile(file, this.db);
  }

  /** The id of the file that an address of Accounter opens, as people copy it from there. */
  public fileIdIn(address: string): string | null {
    const url = URL.canParse(address) ? new URL(address) : null;
    return url && this.origins().includes(url.origin)
      ? (readPath(url.pathname)?.fileId ?? null)
      : null;
  }

  /** A file on the list, for the server itself to read. Null when the caller's businesses have none. */
  public async find(fileId: string): Promise<ListedFile | null> {
    const [file] = await getFile.run({ fileId }, this.db);
    if (!file) {
      return null;
    }
    const { owner_id: ownerId, storage_key: storageKey, content_type: contentType } = file;
    const storage = file.storage as ListedFile['storage'];
    const open = async (signal?: AbortSignal) => {
      const kept = { ownerId, storage, storageKey, contentType };
      const opened = await openFile(this.env, kept, null, { signal });
      if (!opened) {
        log('error', 'file-missing', { fileId, businessId: ownerId });
      }
      return opened;
    };
    return {
      id: file.id,
      ownerId,
      storage,
      storageKey,
      load: async () => {
        const opened = await open();
        if (!opened) {
          throw new Error('The file is not in the storage');
        }
        const content = await new Response(opened.body).arrayBuffer();
        return new File([content], file.name ?? fileId, { type: opened.contentType });
      },
      draw: page =>
        drawPage(this.env, { ownerId, key: storageKey, open }, page, { dpi: READING_DPI }),
    };
  }

  /**
   * The file of a business that was at this address of Cloudinary until it moved to our own storage
   * (`files/move-files.ts`). Null when none has moved from there.
   */
  public async findMoved(from: { ownerId: string; address: string }): Promise<ListedFile | null> {
    const [moved] = await findMovedFile.run(from, this.db);
    return moved ? this.find(moved.id) : null;
  }

  /** The same, and null as well when the caller may not open the file (`findFile`). */
  public async findForReader(fileId: string): Promise<ListedFile | null> {
    const [file, caller] = await Promise.all([this.find(fileId), this.auth.getAuthContext()]);
    const userId = caller?.user?.userId;
    return file && userId && fileAccessOf(userId, caller.memberships).books.includes(file.ownerId)
      ? file
      : null;
  }

  /**
   * Where a person who may see the file opens it, signed in. With `page`, a picture of that page.
   * For what has no file of ours, the address that was recorded for it, such as a link that somebody
   * typed in.
   */
  public addressOf(
    {
      fileId,
      ownerId,
      recorded,
    }: { fileId: string | null; ownerId: string; recorded: string | null },
    page: number | null = null,
  ): string | null {
    if (!fileId) {
      return storedFileAddress(recorded);
    }
    const address = this.urlOf(fileId, page);
    if (this.rawAuth.authType === 'devBypass' && this.rawAuth.token) {
      // Nobody signs in there. What stands for it is a header, which a browser sends with no picture.
      const expiresAt = new Date(Date.now() + DEV_LINK_LIFETIME_MS);
      const link = { fileId, businessId: ownerId, userId: this.rawAuth.token, expiresAt };
      address.searchParams.set(LINK_PARAMETER, this.links.tokenOf(link));
    }
    return address.href;
  }

  /**
   * An address that opens the file for whoever has it, for a few minutes. Null for a caller who does
   * not read the books of its business, and so may not open it themselves (`findFile`).
   */
  public async makeLink({ fileId, ownerId }: { fileId: string; ownerId: string }): Promise<{
    url: URL;
    expiresAt: Date;
  } | null> {
    const caller = await this.auth.getAuthContext();
    const userId = caller?.user?.userId;
    if (!userId) {
      throw new GraphQLError('Sign in to get a link to this file.', {
        extensions: { code: 'UNAUTHENTICATED' },
      });
    }
    if (!fileAccessOf(userId, caller.memberships).books.includes(ownerId)) {
      return null;
    }
    const expiresAt = new Date(Date.now() + LINK_LIFETIME_MS);
    const url = this.urlOf(fileId, null);
    const token = this.links.tokenOf({ fileId, businessId: ownerId, userId, expiresAt });
    url.searchParams.set(LINK_PARAMETER, token);

    const request = this.context?.request;
    const ipAddress = request ? clientInfoOf(request, this.context).ipAddress : null;
    log('info', 'file-link-made', { fileId, businessId: ownerId, userId, ipAddress });
    return { url, expiresAt };
  }

  /**
   * Where a program that cannot sign in sends one new file of the business, within an hour
   * (`receiveFile`), and where the file is then. Null while Cloudinary gets the files.
   */
  public async addressForUpload({
    ownerId,
    contentType,
  }: {
    ownerId: string;
    contentType: string;
  }): Promise<{ uploadUrl: string; fileUrl: string; expiresAt: Date } | null> {
    if (!this.env.fileStorage) {
      return null;
    }
    const caller = await this.auth.getAuthContext();
    const userId = caller?.user?.userId;
    if (!userId) {
      throw new GraphQLError('Sign in to upload a file.', {
        extensions: { code: 'UNAUTHENTICATED' },
      });
    }
    const fileId = randomUUIDv7();
    const expiresAt = new Date(Date.now() + UPLOAD_LIFETIME_MS);
    const fileUrl = this.urlOf(fileId, null).href;
    const uploadUrl = new URL(fileUrl);
    uploadUrl.searchParams.set(
      UPLOAD_PARAMETER,
      this.uploads.tokenOf({ fileId, businessId: ownerId, userId, expiresAt, contentType }),
    );
    return { uploadUrl: uploadUrl.href, fileUrl, expiresAt };
  }

  /** Of this server, and of the web app, which leads on to it. */
  private origins(): string[] {
    const { signIn } = this.env;
    const addresses = [signIn?.publicUrl, signIn?.frontendUrl, this.context?.request?.url];
    return addresses.flatMap(address => (address ? [new URL(address).origin] : []));
  }

  private urlOf(fileId: string, page: number | null): URL {
    // Without signing in there is no setting for it: the server is where the request found it.
    const origin = this.env.signIn?.publicUrl ?? this.context?.request?.url;
    if (!origin) {
      throw new Error('The address of this server is not known');
    }
    return new URL(pathOf({ fileId, page }), origin);
  }
}
