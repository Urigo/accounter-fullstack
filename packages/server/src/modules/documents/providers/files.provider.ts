import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { GraphQLError } from 'graphql';
import { CONTEXT, Inject, Injectable, Optional, Scope } from 'graphql-modules';
import { sql, type IDatabaseConnection } from '@pgtyped/runtime';
import { clientInfoOf } from '../../../auth/client-info.js';
import { FileLinks, LINK_PARAMETER, pathOf, readPath } from '../../../files/file-address.js';
import { fileAccessOf } from '../../../files/find-file.js';
import { getLogger } from '../../../observability/log.js';
import type { RawAuth } from '../../../plugins/auth-plugin.js';
import { ENVIRONMENT, RAW_AUTH } from '../../../shared/tokens.js';
import type { Environment } from '../../../shared/types/index.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { AuthContextProvider } from '../../auth/providers/auth-context.provider.js';
import { storedFileAddress } from '../helpers/stored-file-address.helper.js';
import type { IGetFileQuery, IInsertFileQuery } from '../types.js';

const { log } = getLogger(import.meta.url);

// A file can be stored once and attached twice, which is then the same file.
const insertFile = sql<IInsertFileQuery>`
  INSERT INTO accounter_schema.files (
    owner_id, storage, storage_key, name, content_type, size_bytes, sha256
  )
  VALUES (
    $ownerId!, 'CLOUDINARY', $storageKey!, $name, $contentType, $sizeBytes, $sha256
  )
  ON CONFLICT (owner_id, storage, storage_key) DO UPDATE SET storage_key = EXCLUDED.storage_key
  RETURNING id;`;

const getFile = sql<IGetFileQuery>`
  SELECT owner_id, storage_key
  FROM accounter_schema.files
  WHERE id = $fileId!;`;

/** How long a link works that opens a file without signing in. */
const LINK_LIFETIME_MS = 10 * 60_000;
const DEV_LINK_LIFETIME_MS = 24 * 60 * 60_000;

type NewFile = {
  ownerId: string;
  /** Where the storage has it. */
  address: string;
  /** The file itself, as it was stored; absent when only the storage has read it. */
  file?: File | Blob;
};

const LONGEST_NAME = 150;

/** What somebody called the file, as it can be stored and put in a header. */
function nameOf(file: File | Blob | undefined): string | null {
  const name = file && 'name' in file ? file.name.replace(/\p{Cc}/gu, '').trim() : '';
  return name.slice(0, LONGEST_NAME).toWellFormed() || null;
}

/** Puts a file that is in the storage on the list of its business, and returns its id. */
export async function addFile(
  { ownerId, address, file }: NewFile,
  db: IDatabaseConnection,
): Promise<string> {
  const content = file && Buffer.from(await file.arrayBuffer());
  const [added] = await insertFile.run(
    {
      ownerId,
      storageKey: address,
      name: nameOf(file),
      contentType: file?.type || null,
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

  /** Where the storage has a file. Null when there is none that the caller may open. */
  public async storedAt(fileId: string): Promise<string | null> {
    const [[file], caller] = await Promise.all([
      getFile.run({ fileId }, this.db),
      this.auth.getAuthContext(),
    ]);
    const userId = caller?.user?.userId;
    return file && userId && fileAccessOf(userId, caller.memberships).books.includes(file.owner_id)
      ? file.storage_key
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
