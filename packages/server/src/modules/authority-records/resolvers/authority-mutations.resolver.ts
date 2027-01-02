import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { getLogger, serializeError } from '../../../observability/log.js';
import { errorSimplifier } from '../../../shared/errors.js';
import { todayTimelessDate } from '../../../shared/helpers/tenant-timezone.js';
import { AnthropicProvider } from '../../app-providers/anthropic.js';
import { IsraeliCorporationsRegistryClient } from '../../app-providers/israeli-corporations-registry.js';
import { getActingUserId } from '../../auth/helpers/acting-user.helper.js';
import { resolveReportOwner } from '../../auth/helpers/report-owner.helper.js';
import { ChargesProvider } from '../../charges/providers/charges.provider.js';
import { AuditLogsProvider } from '../../common/providers/audit-logs.provider.js';
import { releaseDbConnectionForExternalWork } from '../../documents/helpers/upload.helper.js';
import { currentDifference } from '../helpers/comparison.helper.js';
import {
  AUTHORITY_DOCUMENT_TYPES,
  MAX_AUTHORITY_DOCUMENT_BYTES,
  readingPrompt,
  readingSchema,
  readingToRows,
} from '../helpers/document-reading.helper.js';
import { normalizeRows, viewForLoading } from '../helpers/input.helper.js';
import { AuthorityBooksProvider } from '../providers/authority-books.provider.js';
import {
  AuthorityRecordsProvider,
  ensureAccount,
  writeSnapshot,
  type AuthorityAccountRecord,
  type AuthoritySnapshotRecord,
} from '../providers/authority-records.provider.js';
import { storeRegistryRecord } from '../providers/company-registry-sync.provider.js';
import type { AuthorityRecordsModule } from '../types.js';
import { AUTHORITY_RECORDS_ACCESS } from './authority-records.resolver.js';

const { log } = getLogger(import.meta.url);

function refuse(message: string, code = 'BAD_USER_INPUT'): never {
  throw new GraphQLError(message, { extensions: { code } });
}

const text = (value: string | null | undefined): string | null => value?.trim() || null;

const activeOwner = (injector: Injector): Promise<string> =>
  resolveReportOwner(injector, null, 'write', AUTHORITY_RECORDS_ACCESS);

/** The file with this id, when the caller may change the records of its business. */
async function writableAccount(injector: Injector, id: string): Promise<AuthorityAccountRecord> {
  const account = await injector.get(AuthorityRecordsProvider).getAccountById(id);
  if (!account) refuse('This file at the authority was not found.', 'NOT_FOUND');
  await resolveReportOwner(injector, account.ownerId, 'write', AUTHORITY_RECORDS_ACCESS);
  return account;
}

/** The snapshot with this id, when the caller may change the records of its business. */
async function writableSnapshot(injector: Injector, id: string): Promise<AuthoritySnapshotRecord> {
  const snapshot = await injector.get(AuthorityRecordsProvider).getSnapshotById(id);
  if (!snapshot) refuse('This snapshot was not found.', 'NOT_FOUND');
  await resolveReportOwner(injector, snapshot.ownerId, 'write', AUTHORITY_RECORDS_ACCESS);
  return snapshot;
}

export const authorityMutationsResolvers: AuthorityRecordsModule.Resolvers = {
  Mutation: {
    saveAuthorityAccount: async (_, { input }, { injector }) => {
      try {
        const ownerId = await activeOwner(injector);
        const userId = await getActingUserId(injector);
        const records = injector.get(AuthorityRecordsProvider);
        return await records.inTransaction(async client => {
          const account = await records.ensureAccount(ownerId, input.kind, client);
          const saved = await records.updateAccount(
            {
              ...account,
              // Omitted keeps, an empty string clears.
              fileNumber: input.fileNumber == null ? account.fileNumber : text(input.fileNumber),
              reportingFrequency: input.reportingFrequency ?? account.reportingFrequency,
              note: input.note == null ? account.note : text(input.note),
            },
            client,
          );
          await injector.get(AuditLogsProvider).log(
            {
              ownerId,
              userId: userId ?? undefined,
              action: 'AUTHORITY_ACCOUNT_SAVED',
              entity: 'authority_account',
              entityId: saved.id,
              details: { kind: saved.kind, reportingFrequency: saved.reportingFrequency },
            },
            client,
          );
          return saved;
        });
      } catch (error) {
        throw errorSimplifier('Failed to save the file at the authority', error);
      }
    },

    loadAuthoritySnapshot: async (_, { input }, { injector }) => {
      try {
        const ownerId = await activeOwner(injector);
        const userId = await getActingUserId(injector);
        const view = viewForLoading(input.accountKind, input.viewKey);
        const captureMethod = input.captureMethod ?? 'TYPED';
        if (captureMethod === 'API' || captureMethod === 'DOCUMENT_READING') {
          refuse(
            `The capture method ${captureMethod} is set by Accounter itself. Use TYPED or FILE_IMPORT.`,
          );
        }
        const rows = normalizeRows(input.accountKind, input.rows);
        const records = injector.get(AuthorityRecordsProvider);
        return await records.inTransaction(async client => {
          const account = await ensureAccount(client, ownerId, input.accountKind);
          const snapshot = await writeSnapshot(client, {
            ownerId,
            accountId: account.id,
            viewKey: view.key,
            captureMethod,
            note: text(input.rows.note),
            periodFrom: input.rows.periodFrom ?? null,
            periodTo: input.rows.periodTo ?? null,
            userId,
            rows,
          });
          await injector.get(AuditLogsProvider).log(
            {
              ownerId,
              userId: userId ?? undefined,
              action: 'AUTHORITY_SNAPSHOT_LOADED',
              entity: 'authority_snapshot',
              entityId: snapshot.id,
              details: { viewKey: view.key, asOfDate: rows.asOfDate, captureMethod },
            },
            client,
          );
          return snapshot;
        });
      } catch (error) {
        throw errorSimplifier('Failed to load the snapshot', error);
      }
    },

    replaceAuthoritySnapshotRows: async (_, { id, input }, { injector }) => {
      try {
        const snapshot = await writableSnapshot(injector, id);
        const userId = await getActingUserId(injector);
        const records = injector.get(AuthorityRecordsProvider);
        const account = await records.getAccountById(snapshot.accountId);
        if (!account) refuse('This file at the authority was not found.', 'NOT_FOUND');
        const rows = normalizeRows(account.kind, input);
        const updated = await records.replaceDraftRows(
          id,
          {
            periodFrom: input.periodFrom ?? null,
            periodTo: input.periodTo ?? null,
            note: input.note == null ? snapshot.note : text(input.note),
          },
          rows,
        );
        await injector.get(AuditLogsProvider).log({
          ownerId: snapshot.ownerId,
          userId: userId ?? undefined,
          action: 'AUTHORITY_SNAPSHOT_ROWS_REPLACED',
          entity: 'authority_snapshot',
          entityId: id,
          details: { viewKey: snapshot.viewKey, asOfDate: rows.asOfDate },
        });
        return updated;
      } catch (error) {
        throw errorSimplifier('Failed to replace the rows of the snapshot', error);
      }
    },

    readAuthorityDocument: async (_, { input, file }, { injector }) => {
      try {
        const ownerId = await activeOwner(injector);
        const userId = await getActingUserId(injector);
        const view = viewForLoading(input.accountKind, input.viewKey);
        const upload = file as File | Blob;
        const mimeType = upload.type.toLowerCase();
        if (!AUTHORITY_DOCUMENT_TYPES.has(mimeType)) {
          refuse('An exported page must be a PDF or a picture.');
        }
        if (upload.size === 0 || upload.size > MAX_AUTHORITY_DOCUMENT_BYTES) {
          refuse('An exported page can be up to 20 MB.');
        }

        // Reading takes a while, and a connection must not wait on it.
        await releaseDbConnectionForExternalWork(injector);
        const reading = await injector
          .get(AnthropicProvider)
          .readDocument(upload, readingPrompt(view), readingSchema(view))
          .catch((error: unknown) => {
            log('warn', 'authority-document-not-read', {
              viewKey: view.key,
              error: serializeError(error),
            });
            throw new GraphQLError('The page could not be read, so enter its rows yourself.', {
              extensions: { code: 'AUTHORITY_DOCUMENT_NOT_READ' },
            });
          });
        const rows = normalizeRows(
          input.accountKind,
          readingToRows(view, reading, input.asOfDate ?? todayTimelessDate()),
        );
        const contentBase64 = Buffer.from(await upload.arrayBuffer()).toString('base64');
        const fileName = text('name' in upload ? upload.name : null) ?? `${view.key}.pdf`;

        const records = injector.get(AuthorityRecordsProvider);
        return await records.inTransaction(async client => {
          const account = await ensureAccount(client, ownerId, input.accountKind);
          const snapshot = await writeSnapshot(client, {
            ownerId,
            accountId: account.id,
            viewKey: view.key,
            captureMethod: 'DOCUMENT_READING',
            note: text(input.note),
            periodFrom: null,
            periodTo: null,
            userId,
            rows,
            file: { name: fileName, mimeType, contentBase64 },
          });
          await injector.get(AuditLogsProvider).log(
            {
              ownerId,
              userId: userId ?? undefined,
              action: 'AUTHORITY_SNAPSHOT_LOADED',
              entity: 'authority_snapshot',
              entityId: snapshot.id,
              details: {
                viewKey: view.key,
                asOfDate: rows.asOfDate,
                captureMethod: 'DOCUMENT_READING',
              },
            },
            client,
          );
          return snapshot;
        });
      } catch (error) {
        throw errorSimplifier('Failed to read the exported page', error);
      }
    },

    confirmAuthoritySnapshot: async (_, { id }, { injector }) => {
      try {
        const snapshot = await writableSnapshot(injector, id);
        const userId = await getActingUserId(injector);
        const confirmed = await injector
          .get(AuthorityRecordsProvider)
          .confirmSnapshot(snapshot.id, userId);
        await injector.get(AuditLogsProvider).log({
          ownerId: snapshot.ownerId,
          userId: userId ?? undefined,
          action: 'AUTHORITY_SNAPSHOT_CONFIRMED',
          entity: 'authority_snapshot',
          entityId: id,
          details: { viewKey: snapshot.viewKey, asOfDate: snapshot.asOfDate },
        });
        return confirmed;
      } catch (error) {
        throw errorSimplifier('Failed to confirm the snapshot', error);
      }
    },

    discardAuthoritySnapshot: async (_, { id }, { injector }) => {
      try {
        const records = injector.get(AuthorityRecordsProvider);
        const snapshot = await records.getSnapshotById(id);
        if (!snapshot) return false;
        await resolveReportOwner(injector, snapshot.ownerId, 'write', AUTHORITY_RECORDS_ACCESS);
        if (snapshot.status !== 'DRAFT') {
          refuse('A confirmed snapshot is kept for good and cannot be removed.');
        }
        const userId = await getActingUserId(injector);
        const discarded = await records.discardDraft(id);
        if (discarded) {
          await injector.get(AuditLogsProvider).log({
            ownerId: snapshot.ownerId,
            userId: userId ?? undefined,
            action: 'AUTHORITY_SNAPSHOT_DISCARDED',
            entity: 'authority_snapshot',
            entityId: id,
            details: { viewKey: snapshot.viewKey, asOfDate: snapshot.asOfDate },
          });
        }
        return discarded;
      } catch (error) {
        throw errorSimplifier('Failed to discard the snapshot', error);
      }
    },

    resolveAuthorityDifference: async (_, { input }, { injector }) => {
      try {
        const account = await writableAccount(injector, input.accountId);
        const userId = await getActingUserId(injector);
        const note = text(input.note);
        if (!note) refuse('Say why: a decision about a difference needs a note.');

        // The decision is written for the difference the server sees now, not for figures the
        // caller sends.
        const current = await currentDifference(injector, account, input.subjectKey);
        if (!current) {
          refuse('This file has no difference by that name. Read the file again and retry.');
        }
        if (current.difference.status === 'MATCH') {
          refuse('The authority and the books agree here, so there is nothing to decide.');
        }
        if (current.difference.status === 'NOT_COMPARED') {
          refuse('Nothing is compared here, so there is no difference to decide about.');
        }

        if (input.chargeId) {
          // The database checks that the charge exists, not whose it is.
          const charge = await injector
            .get(ChargesProvider)
            .getChargeByIdLoader.load(input.chargeId);
          if (!charge || charge.owner_id !== account.ownerId) {
            refuse('The charge was not found in the books of this business.');
          }
        }

        const records = injector.get(AuthorityRecordsProvider);
        await records.inTransaction(async client => {
          await records.saveResolution(
            {
              ownerId: account.ownerId,
              accountId: account.id,
              subjectKey: input.subjectKey,
              kind: input.kind,
              note,
              authorityValue: current.authorityValue,
              booksValue: current.booksValue,
              difference: current.difference.difference,
              chargeId: input.chargeId ?? null,
              resolvedBy: userId,
            },
            client,
          );
          await injector.get(AuditLogsProvider).log(
            {
              ownerId: account.ownerId,
              userId: userId ?? undefined,
              action: 'AUTHORITY_DIFFERENCE_RESOLVED',
              entity: 'authority_account',
              entityId: account.id,
              details: {
                subjectKey: input.subjectKey,
                kind: input.kind,
                difference: current.difference.difference,
              },
            },
            client,
          );
        });

        const resolved = await currentDifference(injector, account, input.subjectKey);
        if (!resolved) refuse('The difference could not be read back after it was saved.');
        return resolved.difference;
      } catch (error) {
        throw errorSimplifier('Failed to save the decision about the difference', error);
      }
    },

    reopenAuthorityDifference: async (_, { accountId, subjectKey }, { injector }) => {
      try {
        const account = await writableAccount(injector, accountId);
        const userId = await getActingUserId(injector);
        const records = injector.get(AuthorityRecordsProvider);
        return await records.inTransaction(async client => {
          const reopened = await records.deleteResolution(
            account.ownerId,
            account.id,
            subjectKey,
            client,
          );
          if (reopened) {
            await injector.get(AuditLogsProvider).log(
              {
                ownerId: account.ownerId,
                userId: userId ?? undefined,
                action: 'AUTHORITY_DIFFERENCE_REOPENED',
                entity: 'authority_account',
                entityId: account.id,
                details: { subjectKey },
              },
              client,
            );
          }
          return reopened;
        });
      } catch (error) {
        throw errorSimplifier('Failed to reopen the difference', error);
      }
    },

    refreshCompanyRegistryRecord: async (_, __, { injector }) => {
      try {
        const ownerId = await activeOwner(injector);
        const userId = await getActingUserId(injector);
        const number = await injector.get(AuthorityBooksProvider).corporationNumber(ownerId);
        if (!number) return null;

        // The registrar is asked outside any transaction: a connection must not wait on it.
        await releaseDbConnectionForExternalWork(injector);
        const corporation = await injector
          .get(IsraeliCorporationsRegistryClient)
          .getCorporationByNumber(number);
        if (!corporation) return null;

        const records = injector.get(AuthorityRecordsProvider);
        const stored = await records.inTransaction(async client => {
          const outcome = await storeRegistryRecord(client, {
            ownerId,
            corporation,
            today: todayTimelessDate(),
            userId,
            // Asked for by hand: store it unless today's snapshot already says the same.
            recheckDays: 1,
          });
          if (outcome.outcome === 'STORED') {
            await injector.get(AuditLogsProvider).log(
              {
                ownerId,
                userId: userId ?? undefined,
                action: 'COMPANY_REGISTRY_REFRESHED',
                entity: 'authority_snapshot',
                entityId: outcome.snapshot.id,
              },
              client,
            );
          }
          return outcome;
        });
        if (stored.outcome === 'BUSY') {
          refuse('The record is being refreshed right now. Try again in a moment.', 'CONFLICT');
        }
        return stored.snapshot;
      } catch (error) {
        throw errorSimplifier('Failed to refresh the Companies Registrar record', error);
      }
    },
  },
};
