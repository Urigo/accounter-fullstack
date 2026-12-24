import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { degradeChargesAccountantApproval } from '../../accountant-approval/helpers/degrade-charges.helper.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import {
  CloudinaryProvider,
  discardUploadsOnFailure,
  type CloudinaryUpload,
} from '../../app-providers/cloudinary.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { ChargesProvider } from '../../charges/providers/charges.provider.js';
import { ChargeTagsProvider } from '../../tags/providers/charge-tags.provider.js';
import { TagsProvider } from '../../tags/providers/tags.provider.js';
import { DocumentsProvider } from '../providers/documents.provider.js';
import type { IGetAllDocumentsResult, IInsertDocumentsParams } from '../types.js';
import { getDocumentFromFile, releaseDbConnectionForExternalWork } from './upload.helper.js';

/** Description given to a charge created by an upload that did not name one. */
export const DEFAULT_NEW_UPLOAD_CHARGE_DESCRIPTION = 'New uploaded documents';

/** Mirrors the `NewDocumentsChargeInput` GraphQL input. */
export type NewUploadChargeInput = {
  userDescription?: string | null;
  tagIds?: ReadonlyArray<string> | null;
};

/** One document to ingest: where its bytes come from, and how to name it in a failure. */
export type DocumentSource = {
  /** Prefixes this source's failure message, e.g. the URL or the file name. */
  label: string;
  /**
   * The label is a user-supplied URL. Such a link can work as a bearer credential (a hosted-invoice
   * or signed download link), so logs show only its host.
   */
  isUrl?: boolean;
  load: () => Promise<File | Blob>;
  /**
   * The file is already in file storage at this URL (the caller's own direct upload): it is read
   * for OCR and recorded under this URL instead of being stored again.
   */
  storedFileUrl?: string;
};

export type UploadToChargeResult =
  { document: IGetAllDocumentsResult } | { __typename: 'CommonError'; message: string };

type DocumentRow = IInsertDocumentsParams['documents'][number];

/** An error's message, plus its direct cause's — the upload helpers wrap the useful part. */
export function describeUploadError(error: unknown): string {
  if (!(error instanceof Error)) {
    return String(error);
  }
  const cause = error.cause instanceof Error ? error.cause.message : undefined;
  return cause && cause !== error.message ? `${error.message}: ${cause}` : error.message;
}

/**
 * Check where an upload is going before any of its (slow, paid) external work starts: an existing
 * charge or a new one, never both, and a new charge's tags must exist and belong to the business
 * the charge is created for. Returns the de-duplicated tag ids to set on a new charge.
 *
 * Existence alone is not enough: RLS lets a request READ every business in its scope, but WRITES
 * only to its single write-target business, and `charge_tags.tag_id` is a bare foreign key. So a
 * tag of another in-scope business would load fine here and then be linked to this business's
 * charge.
 */
export async function validateUploadTarget(
  injector: Injector,
  { chargeId, newCharge }: { chargeId?: string | null; newCharge?: NewUploadChargeInput | null },
): Promise<string[]> {
  if (chargeId && newCharge) {
    throw new GraphQLError(
      'Provide either chargeId (attach to an existing charge) or newCharge (create one), not both',
    );
  }

  const tagIds = [...new Set(newCharge?.tagIds ?? [])];
  if (tagIds.length === 0) {
    return [];
  }

  const [tags, { ownerId }] = await Promise.all([
    injector.get(TagsProvider).getTagByIDLoader.loadMany(tagIds),
    injector.get(AdminContextProvider).getVerifiedAdminContext(),
  ]);

  const unknown: string[] = [];
  const foreign: string[] = [];
  for (const [index, id] of tagIds.entries()) {
    const tag = tags[index];
    if (!tag || tag instanceof Error) {
      unknown.push(id);
    } else if (tag.owner_id !== ownerId) {
      foreign.push(id);
    }
  }
  if (unknown.length > 0) {
    throw new GraphQLError(`Unknown tag id(s): ${unknown.join(', ')}`);
  }
  if (foreign.length > 0) {
    throw new GraphQLError(
      `Tag id(s) belong to a different business than the charge being created: ${foreign.join(', ')}`,
    );
  }
  return tagIds;
}

/**
 * Store the processed documents as a single transaction: on an existing charge, or on one new
 * charge created with its description and tags. The charge's accountant approval is degraded in
 * the same transaction, so a failure anywhere leaves neither an empty charge, nor orphaned or
 * partly stored documents.
 */
async function storeUploadedDocuments(
  injector: Injector,
  {
    chargeId,
    newCharge,
    tagIds,
    documents,
  }: {
    chargeId?: string | null;
    newCharge?: NewUploadChargeInput | null;
    tagIds: string[];
    documents: DocumentRow[];
  },
) {
  // The existing charge, or the one to create. Read before the transaction opens, to keep it short.
  const target = chargeId
    ? { kind: 'existing' as const, chargeId }
    : {
        kind: 'new' as const,
        create: {
          ownerId: (await injector.get(AdminContextProvider).getVerifiedAdminContext()).ownerId,
          userDescription:
            newCharge?.userDescription?.trim() || DEFAULT_NEW_UPLOAD_CHARGE_DESCRIPTION,
        },
      };

  return injector.get(TenantAwareDBClient).transaction(async client => {
    let targetChargeId: string;
    if (target.kind === 'existing') {
      targetChargeId = target.chargeId;
    } else {
      const charge = await injector.get(ChargesProvider).generateCharge(target.create, client);
      if (!charge?.id) {
        throw new Error('Failed to generate new charge for uploaded documents');
      }
      targetChargeId = charge.id;

      for (const tagId of tagIds) {
        await injector
          .get(ChargeTagsProvider)
          .insertChargeTag({ chargeId: targetChargeId, tagId }, client);
      }
    }

    const inserted = (await injector
      .get(DocumentsProvider)
      .insertDocuments(
        { documents: documents.map(document => ({ ...document, chargeId: targetChargeId })) },
        client,
      )) as IGetAllDocumentsResult[];

    // A new charge cannot be approved yet, so this only ever degrades an existing one; it still
    // runs for both, per the charge-mutation rule.
    await degradeChargesAccountantApproval(injector, [targetChargeId]);

    return inserted;
  });
}

/**
 * How a source is named in the server log. A URL source logs only its host, and a fixed label when
 * it doesn't parse, so no path or query reaches the log. Other labels (file names, `document #n`)
 * are logged as they are.
 */
function labelForLog({ label, isUrl }: DocumentSource): string {
  if (!isUrl) {
    return `"${label}"`;
  }
  if (URL.canParse(label)) {
    const url = new URL(label);
    if ((url.protocol === 'http:' || url.protocol === 'https:') && url.host) {
      return url.host;
    }
  }
  return 'an unparsable URL';
}

/**
 * Shared body of the batch upload mutations: load and process every source independently, then
 * store the ones that succeeded on the target charge.
 *
 * - Results are positional — one per source, in input order — and one source's failure never sinks
 *   the others; it becomes a `CommonError` naming that source.
 * - With `chargeId`, documents attach to that charge. Without it, ONE new charge is created for
 *   the whole batch, and only after processing, once at least one document made it: a batch that
 *   fails entirely creates nothing.
 */
export async function uploadDocumentsToCharge(
  injector: Injector,
  {
    sources,
    chargeId,
    newCharge,
    isSensitive,
    describeFailure = describeUploadError,
  }: {
    sources: DocumentSource[];
    chargeId?: string | null;
    newCharge?: NewUploadChargeInput | null;
    isSensitive?: boolean | null;
    describeFailure?: (error: unknown) => string;
  },
): Promise<UploadToChargeResult[]> {
  const tagIds = await validateUploadTarget(injector, { chargeId, newCharge });

  // Download, Cloudinary and OCR are minutes of external I/O; nothing needs the connection until
  // the closing INSERT.
  await releaseDbConnectionForExternalWork(injector);

  const settled = await Promise.all(
    sources.map(async (source, index) => {
      try {
        const file = await source.load();
        const { document, upload } = source.storedFileUrl
          ? await getDocumentFromFile(
              injector,
              file,
              chargeId ?? null,
              isSensitive,
              undefined,
              undefined,
              source.storedFileUrl,
            )
          : await getDocumentFromFile(injector, file, chargeId ?? null, isSensitive);
        return { index, document, upload };
      } catch (error) {
        const errorClass = error instanceof Error ? error.constructor.name : typeof error;
        console.error(
          `Failed processing uploaded document from ${labelForLog(source)}: ${errorClass}`,
        );
        return { index, message: describeFailure(error) };
      }
    }),
  );

  const processed = settled.filter(
    (entry): entry is { index: number; document: DocumentRow; upload: CloudinaryUpload | null } =>
      'document' in entry,
  );

  // The insert is the last step of a job that has already cost a download, an upload and an OCR
  // pass per document, so its failure is reported per position like every other one, rather than
  // as one opaque top-level error. When it fails, the transaction rolls back every row and the
  // files uploaded for them are deleted. A file that was already in storage (`storedFileUrl`) has
  // no upload here and is kept: it is the caller's, who can attach it again.
  let inserted: IGetAllDocumentsResult[] = [];
  let insertError: string | undefined;
  if (processed.length > 0) {
    const documents = processed.map(entry => entry.document);
    try {
      inserted = await discardUploadsOnFailure(
        injector.get(CloudinaryProvider),
        processed.flatMap(entry => (entry.upload ? [entry.upload] : [])),
        () => storeUploadedDocuments(injector, { chargeId, newCharge, tagIds, documents }),
      );
    } catch (error) {
      insertError = `failed storing the processed document: ${describeUploadError(error)}`;
      console.error('Failed storing uploaded documents:', error);
    }
  }

  // `insertDocuments` returns rows in the order it was given them, so the Nth inserted row belongs
  // to the Nth successfully processed source.
  const documentByIndex = new Map(
    processed.map((entry, position) => [entry.index, inserted[position]]),
  );

  return sources.map(({ label }, index): UploadToChargeResult => {
    const document = documentByIndex.get(index);
    if (document) {
      return { document };
    }
    const failure = settled[index];
    const reason =
      'message' in failure
        ? failure.message
        : (insertError ?? 'document was processed but could not be stored');
    return { __typename: 'CommonError', message: `${label}: ${reason}` };
  });
}
