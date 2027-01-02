import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
// oxlint-disable-next-line no-restricted-imports -- type-only, for the transaction client
import type { PoolClient } from 'pg';
import type { Resolvers } from '../../../__generated__/types.js';
import { EMPTY_UUID } from '../../../shared/constants.js';
import { DocumentType } from '../../../shared/enums.js';
import { timelessDateToTenantInstant } from '../../../shared/helpers/index.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { degradeChargesAccountantApproval } from '../../accountant-approval/helpers/degrade-charges.helper.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { CloudinaryProvider } from '../../app-providers/cloudinary.js';
import { GoogleDriveProvider } from '../../app-providers/google-drive/google-drive.provider.js';
import { GreenInvoiceClientProvider } from '../../app-providers/green-invoice-client.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import {
  deleteChargesIfEmpty,
  refuseAgentMoveThatEmptiesCharge,
} from '../../charges/helpers/delete-empty-charges.helper.js';
import { discussionsToDeleteMismatch } from '../../charges/helpers/discussions-to-delete.helper.js';
import { ChargeDiscussionsProvider } from '../../charges/providers/charge-discussions.provider.js';
import { ChargesProvider } from '../../charges/providers/charges.provider.js';
import type { IGetChargesByIdsResult } from '../../charges/types.js';
import {
  assertKeepsExpense,
  assertNotInvoiceOfExpense,
  followMovedInvoice,
} from '../../employee-expenses/helpers/book-expense.helper.js';
import { EmployeeExpensesProvider } from '../../employee-expenses/providers/employee-expenses.provider.js';
import {
  AgentUploadError,
  buildAgentUploadTarget,
  buildOwnUploadTarget,
  checkAgentUploadUrl,
  refuseUploadedFiles,
  uploadTypeOf,
} from '../helpers/agent-upload.helper.js';
import {
  DEFAULT_FILE_PAGES,
  DocumentFileError,
  pagesAtCloudinary,
  pagesDrawn,
  readDocumentFilePages,
  storedFileOf,
  type PageReader,
} from '../helpers/document-file-pages.helper.js';
import {
  fetchRemoteDocument,
  RemoteDocumentError,
} from '../helpers/fetch-remote-document.helper.js';
import { primeGreenInvoiceDocumentsOfBusiness } from '../helpers/prime-green-invoice-documents.helper.js';
import { documentRemovedItemLabel } from '../helpers/removed-item-label.helper.js';
import { MAX_REPROCESS_OCR_BATCH, reprocessDocumentsOcr } from '../helpers/reprocess-ocr.helper.js';
import { addressToRecord } from '../helpers/stored-file-address.helper.js';
import {
  describeUploadError,
  uploadDocumentsToCharge,
  validateUploadTarget,
  type DocumentSource,
} from '../helpers/upload-to-charge.helper.js';
import {
  getDocumentFromFile,
  releaseDbConnectionForExternalWork,
} from '../helpers/upload.helper.js';
import { basicDocumentValidation } from '../helpers/validate-document.helper.js';
import { DocumentsProvider } from '../providers/documents.provider.js';
import { FilesProvider } from '../providers/files.provider.js';
import { IssuedDocumentsProvider } from '../providers/issued-documents.provider.js';
import type { DocumentsModule, IInsertDocumentsParams, IUpdateDocumentParams } from '../types.js';
import {
  commonChargeFields,
  commonDocumentsFields,
  commonFinancialDocumentsFields,
  commonFinancialDocumentValidationField,
} from './common.js';

/**
 * Sort key for the "recent documents" queries: the document date (the instant it starts at for the
 * tenant, as it compares against creation instants), falling back to when the document was created.
 */
function recencyTime(document: { date: TimelessDateString | null; created_at: Date }): number {
  return (
    document.date ? timelessDateToTenantInstant(document.date) : document.created_at
  ).getTime();
}

/**
 * Changes a document that was already loaded, as `DocumentsProvider.updateDocument` asks for. One
 * that moves away from `formerChargeId` and is the invoice of an employee's expense takes the
 * expense along, both or neither.
 */
async function changeDocument(
  injector: Injector,
  params: IUpdateDocumentParams & { documentId: string },
  formerChargeId: string | undefined,
) {
  const { documentId, chargeId } = params;
  return injector.get(TenantAwareDBClient).transaction(async client => {
    const updated = await injector.get(DocumentsProvider).updateDocument(params, client);
    if (chargeId && chargeId !== formerChargeId) {
      await followMovedInvoice(injector, { documentId, chargeId }, client);
    }
    return updated;
  });
}

/** Makes the charge of its own that a document moves to, in the transaction that moves it. */
async function generateChargeForDocument(
  injector: Injector,
  { documentId, ownerId }: { documentId: string; ownerId: string },
  client: PoolClient,
): Promise<string> {
  const newCharge = await injector
    .get(ChargesProvider)
    .generateCharge({ ownerId, userDescription: 'Document unlinked from charge' }, client);
  if (!newCharge) {
    throw new GraphQLError(`Failed to generate new charge for document ID="${documentId}"`);
  }
  return newCharge.id;
}

export const documentsResolvers: DocumentsModule.Resolvers &
  Pick<
    Resolvers,
    | 'UpdateDocumentResult'
    | 'InsertDocumentResult'
    | 'UploadDocumentResult'
    | 'CreateDocumentUploadTargetResult'
    | 'ReprocessDocumentOcrResult'
    | 'Document'
    | 'FinancialDocument'
  > = {
  Query: {
    documents: async (_, __, { injector }) => {
      const dbDocs = await injector.get(DocumentsProvider).getAllDocuments();
      return dbDocs;
    },
    documentsByFilters: async (_, { filters }, { injector }) => {
      const dbDocs = await injector.get(DocumentsProvider).getDocumentsByExtendedFilters(filters);
      // `missingInfo` reuses the shared basicDocumentValidation logic, so it is
      // applied here rather than duplicating its semantics in SQL.
      if (filters.missingInfo) {
        return dbDocs.filter(doc => !basicDocumentValidation(doc));
      }
      return dbDocs;
    },
    documentById: async (_, { documentId }, { injector }) => {
      const doc = await injector.get(DocumentsProvider).getDocumentsByIdLoader.load(documentId);
      return doc ?? null;
    },
    documentsByIds: async (_, { documentIds }, { injector }) => {
      // De-dupe ids so a repeated id doesn't yield duplicate rows. RLS narrows
      // the underlying query to the caller's read scope, so ids outside it
      // resolve to `undefined` (the loader's miss value) and are dropped here —
      // the response only ever carries documents the caller may read.
      const uniqueIds = [...new Set(documentIds)];
      const loaded = await injector
        .get(DocumentsProvider)
        .getDocumentsByIdLoader.loadMany(uniqueIds);
      return loaded.filter(
        (doc): doc is Exclude<typeof doc, Error | undefined | null> =>
          doc != null && !(doc instanceof Error),
      );
    },
    documentFilePages: async (_, { documentId, fromPage, count }, { injector }) => {
      const document = await injector
        .get(DocumentsProvider)
        .getDocumentsByIdLoader.load(documentId);
      if (!document) {
        return null;
      }
      if (!document.file_id && !document.file_url && !document.image_url) {
        throw new GraphQLError('This document has no file.');
      }
      const file = document.file_id
        ? await injector.get(FilesProvider).find(document.file_id)
        : null;
      let reader: PageReader;
      if (file?.storage === 'OWN') {
        reader = pagesDrawn(file);
      } else {
        const storage = injector.get(CloudinaryProvider);
        // An issued document's file is at the invoicing provider; its image is the stored copy of it.
        const stored = storedFileOf([document.file_url, document.image_url], storage.cloudName);
        if (!stored) {
          throw new GraphQLError(
            "This document's file is not in Accounter's file storage, so its pages cannot be shown. Its address is in the document's file field.",
          );
        }
        reader = pagesAtCloudinary(page => storage.pageImageUrl(stored, page));
      }
      await releaseDbConnectionForExternalWork(injector);
      try {
        return await readDocumentFilePages({
          fromPage: fromPage ?? 1,
          count: count ?? DEFAULT_FILE_PAGES,
          reader,
        });
      } catch (error) {
        if (error instanceof DocumentFileError) {
          throw new GraphQLError(error.message);
        }
        throw error;
      }
    },
    documentFileLink: async (_, { documentId }, { injector }) => {
      const document = await injector
        .get(DocumentsProvider)
        .getDocumentsByIdLoader.load(documentId);
      if (!document) {
        return null;
      }
      if (!document.file_id) {
        throw new GraphQLError(
          document.file_url || document.image_url
            ? "This document's file is not in Accounter's file storage, so there is no link to make. Its address is in the document's file field."
            : 'This document has no file.',
        );
      }
      return injector
        .get(FilesProvider)
        .makeLink({ fileId: document.file_id, ownerId: document.owner_id });
    },
    recentDocumentsByBusiness: async (_, { businessId, limit }, { injector }) => {
      const businessDocs = await injector
        .get(DocumentsProvider)
        .getDocumentsByBusinessIdLoader.load(businessId);
      if (!businessDocs?.length) {
        return [];
      }
      const sortedDocs = [...businessDocs].sort((a, b) => recencyTime(b) - recencyTime(a));
      const recentDocs = sortedDocs.slice(0, limit ?? 7);
      // Issued documents read their Green Invoice original for the description: fetch those in a
      // few searches now rather than one request per document later.
      await primeGreenInvoiceDocumentsOfBusiness(
        injector,
        businessId,
        recentDocs.map(doc => doc.id),
      );
      return recentDocs;
    },
    recentDocumentsByClient: async (_, { clientId, limit }, { injector }) => {
      const clientDocs = await injector
        .get(IssuedDocumentsProvider)
        .getIssuedDocumentsByClientIdLoader.load(clientId);
      if (!clientDocs?.length) {
        return [];
      }
      const sortedDocs = [...clientDocs].sort((a, b) => recencyTime(b) - recencyTime(a));
      return sortedDocs.slice(0, limit ?? 7);
    },
    recentIssuedDocumentsByType: async (_, { documentType, limit = 3 }, { injector }) => {
      const docs = await injector
        .get(IssuedDocumentsProvider)
        .getIssuedDocumentsByType({ type: documentType, limit });
      return docs;
    },
  },
  Mutation: {
    uploadDocument: async (_, { file, chargeId }, { injector }) => {
      try {
        const newDocument = await getDocumentFromFile(injector, file, chargeId);

        const [document] = await injector
          .get(DocumentsProvider)
          .insertDocuments({ documents: [newDocument] });

        await degradeChargesAccountantApproval(injector, [document?.charge_id, chargeId]);

        return { document };
      } catch (e) {
        const message = 'Error uploading document';
        console.error(`${message}: ${e}`);
        return {
          __typename: 'CommonError',
          message,
        };
      }
    },
    batchUploadDocuments: async (
      _,
      { documents, isSensitive, chargeId, newCharge },
      { injector },
    ) => {
      return uploadDocumentsToCharge(injector, {
        sources: documents.map((document, index) => ({
          label: ('name' in document && document.name) || `document #${index + 1}`,
          load: async () => document,
        })),
        chargeId,
        newCharge,
        isSensitive,
      });
    },
    createDocumentUploadTarget: async (_, { contentType, filePath }, { injector }) => {
      const { ownerId } = await injector.get(AdminContextProvider).getVerifiedAdminContext();
      try {
        const address = await injector
          .get(FilesProvider)
          .addressForUpload({ ownerId, contentType: uploadTypeOf(contentType).type });
        if (address) {
          return buildOwnUploadTarget({ address, contentType, filePath });
        }
        const account = injector.get(CloudinaryProvider).getSignedUploadAccount();
        if (!account) {
          return {
            __typename: 'CommonError',
            message: 'File storage is not configured on this server, so files cannot be uploaded',
          };
        }
        return buildAgentUploadTarget({ account, businessId: ownerId, contentType, filePath });
      } catch (error) {
        if (error instanceof AgentUploadError) {
          return { __typename: 'CommonError', message: error.message };
        }
        throw error;
      }
    },
    batchUploadDocumentsFromUrls: async (
      _,
      { urls, isSensitive, chargeId, newCharge },
      { injector },
    ) => {
      // A file the caller uploaded directly (createDocumentUploadTarget) is already in file
      // storage: it is reused, and only when it was uploaded for this business.
      const cloudName = injector.get(CloudinaryProvider).cloudName;
      const businessId = cloudName
        ? (await injector.get(AdminContextProvider).getVerifiedAdminContext()).ownerId
        : undefined;

      const sourceOf = async (url: string): Promise<DocumentSource> => {
        const refused = (reason: string): DocumentSource => ({
          label: url,
          isUrl: true,
          load: () => Promise.reject(new RemoteDocumentError(reason)),
        });

        // The file of another document, by the address that Accounter shows for it.
        const fileId = injector.get(FilesProvider).fileIdIn(url);
        if (fileId) {
          const file = await injector.get(FilesProvider).findForReader(fileId);
          return file
            ? { label: url, isUrl: true, load: file.load, inStorage: file }
            : refused('There is no such file in Accounter, or you may not open it');
        }

        const upload = businessId
          ? checkAgentUploadUrl(url, { cloudName, businessId })
          : { kind: 'other' as const };
        if (upload.kind === 'refused') {
          return refused(upload.reason);
        }
        if (upload.kind === 'own' && businessId) {
          const { fileUrl } = upload;
          const moved = await injector
            .get(FilesProvider)
            .findMoved({ ownerId: businessId, address: fileUrl });
          return {
            label: url,
            isUrl: true,
            load: moved?.load ?? (() => fetchRemoteDocument(fileUrl)),
            inStorage: moved ?? { storage: 'CLOUDINARY', storageKey: fileUrl },
          };
        }
        return {
          label: url,
          isUrl: true,
          // A Drive share link is not a download link — `/file/d/<id>/view`
          // answers with an HTML page — so those go through the Drive API.
          load: () =>
            GoogleDriveProvider.isFileUrl(url)
              ? injector.get(GoogleDriveProvider).fetchFileFromUrl(url)
              : fetchRemoteDocument(url),
        };
      };

      return uploadDocumentsToCharge(injector, {
        sources: await Promise.all(urls.map(sourceOf)),
        chargeId,
        newCharge,
        isSensitive,
        describeFailure: error =>
          error instanceof RemoteDocumentError
            ? error.message
            : `Failed ingesting document from URL: ${describeUploadError(error)}`,
      });
    },
    batchUploadDocumentsFromGoogleDrive: async (
      _,
      { sharedFolderUrl, chargeId, isSensitive, newCharge },
      { injector },
    ) => {
      const isValidGoogleDriveUrl = (url: string): boolean => {
        try {
          const parsedUrl = new URL(url);
          return (
            parsedUrl.hostname === 'drive.google.com' && parsedUrl.pathname.includes('/folders/')
          );
        } catch {
          return false;
        }
      };

      if (!isValidGoogleDriveUrl(sharedFolderUrl)) {
        throw new GraphQLError('Invalid Google Drive folder URL');
      }

      // Refuse a bad target before downloading the whole folder.
      await validateUploadTarget(injector, { chargeId, newCharge });

      // Downloading a whole shared folder is external I/O — release the pooled
      // connection for its duration (see the helper).
      await releaseDbConnectionForExternalWork(injector);

      const files = await injector
        .get(GoogleDriveProvider)
        .fetchFilesFromSharedFolder(sharedFolderUrl);

      return uploadDocumentsToCharge(injector, {
        sources: files.map((file, index) => ({
          label: file.name || `file #${index + 1}`,
          load: async () => file,
        })),
        chargeId,
        newCharge,
        isSensitive,
      });
    },
    updateDocument: async (_, { fields, documentId }, context) => {
      const { injector } = context;
      try {
        let chargeId: string | undefined = undefined;
        let ownerOfNewCharge: string | undefined = undefined;
        const [document, expense] = await Promise.all([
          injector.get(DocumentsProvider).getDocumentsByIdLoader.load(documentId),
          injector.get(EmployeeExpensesProvider).getExpenseOfInvoice(documentId),
        ]);
        // capture the document's current charge so it too gets re-flagged when
        // the document moves to (or is unlinked to) a different charge
        const formerChargeId = document?.charge_id ?? undefined;

        if (fields.chargeId) {
          await refuseAgentMoveThatEmptiesCharge(
            context,
            [formerChargeId],
            { documentIds: [documentId], employeePaymentIds: [expense?.trip_expense_id] },
            [fields.chargeId],
          );
        }

        if (fields.chargeId === EMPTY_UUID) {
          // case unlinked from charge
          if (!document) {
            throw new GraphQLError(`Document ID="${documentId}" not valid`);
          }
          if (document.charge_id) {
            const charge = await injector
              .get(ChargesProvider)
              .getChargeByIdLoader.load(document.charge_id);
            if (!charge) {
              throw new GraphQLError(
                `Former document's charge ID ("${fields.chargeId}") not valid`,
              );
            }
            ownerOfNewCharge = charge.owner_id;
          }
        } else if (fields.chargeId) {
          // case new charge ID
          const charge = await injector
            .get(ChargesProvider)
            .getChargeByIdLoader.load(fields.chargeId);
          if (!charge) {
            throw new GraphQLError(`Charge ID="${fields.chargeId}" not valid`);
          }
          chargeId = charge.id;
        }

        const fileUrl = addressToRecord(fields.file, {
          fileId: document?.file_id ?? null,
          recorded: document?.file_url ?? null,
        });
        const imageUrl = addressToRecord(fields.image, {
          fileId: document?.file_id ?? null,
          recorded: document?.image_url ?? null,
        });
        refuseUploadedFiles(injector, [fileUrl, imageUrl]);
        const adjustedFields = {
          documentId,
          currencyCode: fields.amount?.currency ?? null,
          creditorId: fields.creditorId ?? null,
          debtorId: fields.debtorId ?? null,
          date: fields.date ?? null,
          fileUrl,
          imageUrl,
          serialNumber: fields.serialNumber ?? null,
          totalAmount: fields.amount?.raw ?? null,
          type: fields.documentType ?? null,
          vatAmount: fields.vat?.raw ?? null,
          vatReportDateOverride: fields.vatReportDateOverride ?? null,
          noVatAmount: fields.noVatAmount ?? null,
          isReviewed: true,
          allocationNumber: fields.allocationNumber ?? null,
          exchangeRateOverride: fields.exchangeRateOverride ?? null,
          description: fields.description ?? null,
          remarks: fields.remarks ?? null,
        } satisfies Omit<IUpdateDocumentParams, 'chargeId'>;
        if (document && expense) {
          assertKeepsExpense(document, adjustedFields);
        }
        const res = await injector.get(TenantAwareDBClient).transaction(async client => {
          if (ownerOfNewCharge) {
            chargeId = await generateChargeForDocument(
              injector,
              { documentId, ownerId: ownerOfNewCharge },
              client,
            );
          }
          return changeDocument(
            injector,
            { ...adjustedFields, chargeId: chargeId ?? null },
            formerChargeId,
          );
        });
        if (!res || res.length === 0) {
          throw new Error(`Document ID="${documentId}" not found`);
        }

        // the former charge may be left empty by the move - delete it to avoid a ghost charge, and
        // report it so the client can drop its row instead of refetching a charge that no longer
        // exists
        const [deletedChargeId = null] = fields.chargeId
          ? await deleteChargesIfEmpty([formerChargeId], injector, { keepChargeIds: [chargeId] })
          : [];

        await degradeChargesAccountantApproval(injector, [formerChargeId, chargeId]);

        return {
          document: res[0],
          deletedChargeId,
        };
      } catch (e) {
        if (e instanceof GraphQLError) {
          throw e;
        }
        return {
          __typename: 'CommonError',
          message: (e as Error)?.message ?? 'Unknown error',
        };
      }
    },
    deleteDocument: async (_, { documentId, discussionsToDelete }, { injector }) => {
      try {
        const document = await injector
          .get(DocumentsProvider)
          .getDocumentsByIdLoader.load(documentId);
        if (!document) {
          throw new GraphQLError(`Document ID="${documentId}" not found`);
        }
        await assertNotInvoiceOfExpense(injector, documentId);
        const chargeId = document.charge_id ?? null;

        // One transaction: the document's discussions move up to its charge, or, for a document
        // with no charge, are deleted, and then the document goes. The count is the number the
        // delete actually removed, so a discussion added since the caller looked cannot slip
        // through: a mismatch rolls the whole delete back.
        await injector.get(TenantAwareDBClient).transaction(async client => {
          const discussions = injector.get(ChargeDiscussionsProvider);
          if (chargeId) {
            await discussions.moveDocumentDiscussionsToCharge(
              { documentId, chargeId, removedItemLabel: documentRemovedItemLabel(document) },
              client,
            );
          } else {
            const deleted = await discussions.deleteDocumentDiscussions(documentId, client);
            if (deleted !== (discussionsToDelete ?? 0)) {
              throw discussionsToDeleteMismatch(
                `document "${documentId}", which has no charge,`,
                deleted,
                discussionsToDelete,
              );
            }
          }
          const res = await injector.get(DocumentsProvider).deleteDocument({ documentId }, client);
          if (res.length !== 1) {
            throw new GraphQLError(
              res.length === 0
                ? 'Document not found'
                : `More than one document found and deleted: ${res}`,
            );
          }
        });

        await degradeChargesAccountantApproval(injector, [chargeId]);
        // a charge that now holds the document's discussions is not empty, so it is kept
        const [deletedChargeId = null] = await deleteChargesIfEmpty([chargeId], injector);
        return {
          success: true,
          chargeId,
          deletedChargeId,
        };
      } catch (e) {
        if (e instanceof GraphQLError) {
          throw e;
        }
        throw new GraphQLError(`Failed to delete document ID="${documentId}": ${e}`);
      }
    },
    insertDocument: async (_, { record }, { injector }) => {
      let charge: IGetChargesByIdsResult | undefined;
      try {
        refuseUploadedFiles(injector, [record.file, record.image]);
        if (record.chargeId) {
          charge = await injector.get(ChargesProvider).getChargeByIdLoader.load(record.chargeId);

          if (!charge) {
            throw new Error(`Charge ID='${record.chargeId}' not found`);
          }
        }

        const { ownerId } = await injector.get(AdminContextProvider).getVerifiedAdminContext();

        const newDocument: IInsertDocumentsParams['documents']['0'] = {
          ownerId: charge?.owner_id ?? ownerId,
          // Only an address is given here: see uploadDocument for a file.
          fileId: null,
          image: record.image ? record.image.toString() : null,
          file: record.file ? record.file.toString() : null,
          documentType: record.documentType ?? DocumentType.Unprocessed,
          serialNumber: record.serialNumber ?? null,
          date: record.date ?? null,
          amount: record.amount?.raw ?? null,
          currencyCode: record.amount?.currency ?? null,
          vat: record.vat?.raw ?? null,
          chargeId: record.chargeId ?? null,
          vatReportDateOverride: record.vatReportDateOverride ?? null,
          noVatAmount: record.noVatAmount ?? null,
          creditorId: record.creditorId ?? null,
          debtorId: record.debtorId ?? null,
          allocationNumber: record.allocationNumber ?? null,
          exchangeRateOverride: record.exchangeRateOverride ?? null,
          fileHash: null,
          description: record.description ?? null,
          remarks: record.remarks ?? null,
        };
        const res = await injector
          .get(DocumentsProvider)
          .insertDocuments({ documents: [newDocument] });

        if (!res || res.length === 0) {
          throw new Error(`Failed to insert ledger record to charge ID='${record.chargeId}'`);
        }

        await degradeChargesAccountantApproval(injector, [res[0]?.charge_id, record.chargeId]);

        return { document: res[0] };
      } catch (e) {
        return {
          __typename: 'CommonError',
          message: `Error inserting new ledger record:\n  ${
            (e as Error)?.message ?? 'Unknown error'
          }`,
        };
      }
    },
    reprocessDocumentOcr: async (_, { documentId }, { injector }) => {
      const [result] = await reprocessDocumentsOcr(injector, [documentId]);
      return result!;
    },
    batchReprocessDocumentsOcr: async (_, { documentIds }, { injector }) => {
      if (documentIds.length > MAX_REPROCESS_OCR_BATCH) {
        throw new GraphQLError(
          `Cannot re-process more than ${MAX_REPROCESS_OCR_BATCH} documents at a time (got ${documentIds.length})`,
        );
      }
      return reprocessDocumentsOcr(injector, documentIds);
    },
    closeDocument: async (_, { id }, { injector }) => {
      try {
        const issuedDocument = await injector
          .get(IssuedDocumentsProvider)
          .getIssuedDocumentsByIdLoader.load(id);
        if (!issuedDocument) {
          throw new GraphQLError(`Issued document ID="${id}" not found. Are you sure it exists?`);
        }
        if (!issuedDocument.external_id) {
          throw new GraphQLError(`Issued document ID="${id}" has no external ID. Cannot close it.`);
        }
        const res = await injector
          .get(GreenInvoiceClientProvider)
          .closeDocument(issuedDocument.external_id);

        if (res) {
          // update document's status
          await injector
            .get(IssuedDocumentsProvider)
            .updateIssuedDocument({
              documentId: id,
              status: 'CLOSED',
            })
            .catch(e => {
              const message = `Failed to update document's status (ID ${id})`;
              console.error(`${message}: ${e}`);
              if (e instanceof GraphQLError) {
                throw e;
              }
              throw new GraphQLError(message);
            });

          return true;
        }
        throw new GraphQLError(`Failed to close document ID="${id}"`);
      } catch (e) {
        console.error(`Failed to close document ID="${id}":`, e);
        throw new GraphQLError(`Failed to close document ID="${id}"`);
      }
    },
    chargeSpreadDocuments: async (_, { chargeId, documentIdsToKeep }, { injector }) => {
      const chargeIds: string[] = [chargeId];

      try {
        // validate charge and get owner ID
        const charge = await injector.get(ChargesProvider).getChargeByIdLoader.load(chargeId);
        if (!charge) {
          throw new GraphQLError(`Charge ID="${chargeId}" not valid`);
        }

        // get all docs
        const documents = await injector
          .get(DocumentsProvider)
          .getDocumentsByChargeIdLoader.load(chargeId);
        if (documents.length === 0) {
          return [];
        }

        // filter out the ones to keep
        const documentsToSpread = documents.filter(doc => !documentIdsToKeep?.includes(doc.id));
        if (documentsToSpread.length === 0) {
          return [];
        }

        // for each of the remaining docs, create a new charge and move the doc there: all of them
        // or, when one of them cannot move, none
        await injector.get(TenantAwareDBClient).transaction(async client => {
          for (const document of documentsToSpread) {
            const newChargeId = await generateChargeForDocument(
              injector,
              { documentId: document.id, ownerId: document.owner_id ?? charge.owner_id },
              client,
            );
            const res = await changeDocument(
              injector,
              { documentId: document.id, chargeId: newChargeId },
              chargeId,
            );
            if (!res || res.length === 0) {
              throw new Error(`Document ID="${document.id}" not found`);
            }
            chargeIds.push(newChargeId);
          }
        });

        // the original charge may be left empty once all its documents are spread - delete it to
        // avoid a ghost charge
        const [deletedChargeId] = await deleteChargesIfEmpty([chargeId], injector);
        if (deletedChargeId) {
          chargeIds.splice(chargeIds.indexOf(deletedChargeId), 1);
        }

        // the original charge lost documents; re-flag it for accountant review
        await degradeChargesAccountantApproval(injector, [chargeId]);
      } catch (e) {
        console.error(`Failed to spread documents for charge ID="${chargeId}":`, e);
        if (e instanceof GraphQLError) {
          throw e;
        }
        throw new GraphQLError(`Failed to spread documents for charge ID="${chargeId}"`);
      }

      const charges = await injector.get(ChargesProvider).getChargeByIdLoader.loadMany(chargeIds);

      return charges.filter(
        (charge): charge is IGetChargesByIdsResult => charge !== null && !(charge instanceof Error),
      );
    },
  },
  Document: {
    __resolveType: (documentRoot, _context, _info) => {
      switch (documentRoot?.type) {
        case DocumentType.Invoice: {
          return 'Invoice';
        }
        case DocumentType.Receipt: {
          return 'Receipt';
        }
        case DocumentType.InvoiceReceipt: {
          return 'InvoiceReceipt';
        }
        case DocumentType.CreditInvoice: {
          return 'CreditInvoice';
        }

        case DocumentType.Proforma: {
          return 'Proforma';
        }
        default: {
          return 'Unprocessed';
        }
      }
    },
  },
  FinancialDocument: {
    __resolveType: (documentRoot, _context, _info) => {
      switch (documentRoot?.type) {
        case DocumentType.Invoice: {
          return 'Invoice';
        }
        case DocumentType.Receipt: {
          return 'Receipt';
        }
        case DocumentType.InvoiceReceipt: {
          return 'InvoiceReceipt';
        }
        case DocumentType.CreditInvoice: {
          return 'CreditInvoice';
        }

        case DocumentType.Proforma: {
          return 'Proforma';
        }
        default: {
          throw new GraphQLError(`FinancialDocument type "${documentRoot?.type}" is not supported`);
        }
      }
    },
  },
  UpdateDocumentResult: {
    __resolveType: (obj, _context, _info) => {
      if ('__typename' in obj && obj.__typename === 'CommonError') return 'CommonError';
      return 'UpdateDocumentSuccessfulResult';
    },
  },
  InsertDocumentResult: {
    __resolveType: (obj, _context, _info) => {
      if ('__typename' in obj && obj.__typename === 'CommonError') return 'CommonError';
      return 'InsertDocumentSuccessfulResult';
    },
  },
  UploadDocumentResult: {
    __resolveType: (obj, _context, _info) => {
      if ('__typename' in obj && obj.__typename === 'CommonError') return 'CommonError';
      return 'UploadDocumentSuccessfulResult';
    },
  },
  CreateDocumentUploadTargetResult: {
    __resolveType: (obj, _context, _info) => {
      if ('__typename' in obj && obj.__typename === 'CommonError') return 'CommonError';
      return 'DocumentUploadTarget';
    },
  },
  ReprocessDocumentOcrResult: {
    __resolveType: (obj, _context, _info) => {
      if ('__typename' in obj && obj.__typename === 'CommonError') return 'CommonError';
      return 'ReprocessDocumentOcrSuccessfulResult';
    },
  },
  Invoice: {
    ...commonDocumentsFields,
    ...commonFinancialDocumentsFields,
    ...commonFinancialDocumentValidationField,
  },
  InvoiceReceipt: {
    ...commonDocumentsFields,
    ...commonFinancialDocumentsFields,
    ...commonFinancialDocumentValidationField,
  },
  CreditInvoice: {
    ...commonDocumentsFields,
    ...commonFinancialDocumentsFields,
    ...commonFinancialDocumentValidationField,
  },
  Proforma: {
    ...commonDocumentsFields,
    ...commonFinancialDocumentsFields,
    ...commonFinancialDocumentValidationField,
  },
  Unprocessed: {
    ...commonDocumentsFields,
    ...commonFinancialDocumentsFields,
  },
  OtherDocument: {
    ...commonDocumentsFields,
    ...commonFinancialDocumentsFields,
  },
  Receipt: {
    ...commonDocumentsFields,
    ...commonFinancialDocumentsFields,
    ...commonFinancialDocumentValidationField,
  },
  CommonCharge: commonChargeFields,
  FinancialCharge: commonChargeFields,
  ConversionCharge: commonChargeFields,
  SalaryCharge: commonChargeFields,
  InternalTransferCharge: commonChargeFields,
  DividendCharge: commonChargeFields,
  BusinessTripCharge: commonChargeFields,
  MonthlyVatCharge: commonChargeFields,
  BankDepositCharge: commonChargeFields,
  ForeignSecuritiesCharge: commonChargeFields,
  CreditcardBankCharge: commonChargeFields,
};
