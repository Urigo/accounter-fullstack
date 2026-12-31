import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { agentClientOf } from '@accounter/yoga-plugin-agent-api';
import { errorSimplifier } from '../../../shared/errors.js';
import { todayTimelessDate } from '../../../shared/helpers/tenant-timezone.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { AnnualAuditProvider } from '../../annual-audit/providers/annual-audit.provider.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { getActingUserId } from '../../auth/helpers/acting-user.helper.js';
import { resolveReportOwner } from '../../auth/helpers/report-owner.helper.js';
import { AuditLogsProvider } from '../../common/providers/audit-logs.provider.js';
import {
  buildDocument,
  type DocumentModel,
  type DocumentRowKind,
} from '../helpers/document-builder.helper.js';
import { loadDocumentInput } from '../helpers/document-data.helper.js';
import { differsFromFinal, documentId, finalizeConflict } from '../helpers/final-model.helper.js';
import {
  DEFAULT_LABELS,
  DEFAULT_TABLE_TITLE,
  LABEL_KEYS,
  settingsAnAgentMaySave,
  settingsForAnotherYear,
  starterDocumentSettings,
  validateDocumentSettings,
  type DocumentSettings,
} from '../helpers/settings.helper.js';
import {
  storedFinalModel,
  storedSettings,
  TaxAdjustmentDocumentProvider,
  type TaxAdjustmentDocumentFinalRow,
  type TaxAdjustmentDocumentRow,
} from '../providers/tax-adjustment-document.provider.js';
import type { TaxAdjustmentDocumentModule } from '../types.js';

/**
 * Who may read and change a business's tax adjustment document: the roles of the annual audit.
 * The typeDefs' `@requiresAnyRole` directive repeats this list as a literal and must be kept in
 * sync with it.
 */
const DOCUMENT_ACCESS = {
  allowedRoles: ['business_owner', 'accountant'],
  subject: 'tax adjustment document',
};

/** The years the tax computation is defined for (`loadAnnualTaxData`). */
const FIRST_YEAR = 2000;
const LAST_YEAR = 2100;

/** The annual audit step that stands for the tax report. */
const ANNUAL_AUDIT_TAX_REPORT_STEP = '13';

function assertDocumentYear(year: number): void {
  if (!Number.isInteger(year) || year < FIRST_YEAR || year > LAST_YEAR) {
    throw new GraphQLError(
      `Invalid year ${year}: the tax adjustment document is kept for the years ${FIRST_YEAR} to ${LAST_YEAR}.`,
      { extensions: { code: 'BAD_USER_INPUT' } },
    );
  }
}

/** The settings a person sent, or a refusal that lists every problem, one sentence per line. */
function settingsOrRefusal(result: ReturnType<typeof validateDocumentSettings>): DocumentSettings {
  if (!result.settings) {
    throw new GraphQLError(result.errors.join('\n'), { extensions: { code: 'BAD_USER_INPUT' } });
  }
  return result.settings;
}

function parseSettingsArgument(json: string): DocumentSettings {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new GraphQLError('The tax adjustment document settings are not valid JSON.', {
      extensions: { code: 'BAD_USER_INPUT' },
    });
  }
  return settingsOrRefusal(validateDocumentSettings(raw));
}

/**
 * The GraphQL `TaxAdjustmentDocumentSettings` of a business and year. `saved` is the year's row
 * when the caller already holds it (null: the year has none); omitted, it is read.
 */
async function settingsInfo(
  injector: Injector,
  ownerId: string,
  year: number,
  saved?: TaxAdjustmentDocumentRow | null,
) {
  const provider = injector.get(TaxAdjustmentDocumentProvider);
  const [row, earlier, final] = await Promise.all([
    saved === undefined ? provider.getByYear(ownerId, year) : saved,
    provider.getLatestBefore(ownerId, year),
    provider.getFinal(ownerId, year),
  ]);
  return {
    id: `${ownerId}:${year}`,
    ownerId,
    year,
    settings: row ? JSON.stringify(storedSettings(row)) : null,
    inheritFromYear: earlier?.year ?? null,
    defaultLabels: LABEL_KEYS.map(key => ({ key, label: DEFAULT_LABELS[key] })),
    defaultTableTitle: DEFAULT_TABLE_TITLE,
    finalizedAt: final?.finalized_at ?? null,
    updatedAt: row?.updated_at ?? null,
  };
}

const ROW_KINDS = {
  opening: 'OPENING',
  heading: 'HEADING',
  item: 'ITEM',
  subtotal: 'SUBTOTAL',
  total: 'TOTAL',
  split: 'SPLIT',
  basket: 'BASKET',
  carried: 'CARRIED',
} as const satisfies Record<DocumentRowKind, string>;

/**
 * The GraphQL `TaxAdjustmentDocument` of a document: the draft as computed now, or a final copy.
 *
 * @param final the year's final copy, when it has one
 * @param differs on a draft, whether it prints differently from the final copy; null without one
 */
function documentInfo(
  model: DocumentModel,
  status: 'DRAFT' | 'FINAL',
  final: TaxAdjustmentDocumentFinalRow | undefined,
  differs: boolean | null = null,
) {
  return {
    id: documentId(model.ownerId, model.year, status),
    ownerId: model.ownerId,
    year: model.year,
    status,
    finalizedAt: final?.finalized_at ?? null,
    finalizeReason: final?.finalize_reason ?? null,
    differsFromFinal: differs,
    periodEnd: model.periodEnd as TimelessDateString,
    company: model.company,
    letter: { ...model.letter, date: model.letter.date as TimelessDateString | null },
    table: {
      ...model.table,
      rows: model.table.rows.map(row => ({ ...row, kind: ROW_KINDS[row.kind] })),
    },
    signature: {
      date: model.signature.date as TimelessDateString | null,
      signatories: model.signature.signatories,
    },
    checks: model.checks,
  };
}

export const taxAdjustmentDocumentResolvers: TaxAdjustmentDocumentModule.Resolvers = {
  Query: {
    taxAdjustmentDocumentSettings: async (_, { year, ownerId: requestedOwnerId }, { injector }) => {
      try {
        const ownerId = await resolveReportOwner(
          injector,
          requestedOwnerId,
          'read',
          DOCUMENT_ACCESS,
        );
        return await settingsInfo(injector, ownerId, year);
      } catch (error) {
        throw errorSimplifier(
          `Failed to get the tax adjustment document settings of ${year}`,
          error,
        );
      }
    },
    taxAdjustmentDocument: async (
      _,
      { year, ownerId: requestedOwnerId, version },
      { injector },
    ) => {
      try {
        const ownerId = await resolveReportOwner(
          injector,
          requestedOwnerId,
          'read',
          DOCUMENT_ACCESS,
        );
        const provider = injector.get(TaxAdjustmentDocumentProvider);
        const [row, finalRow] = await Promise.all([
          provider.getByYear(ownerId, year),
          provider.getFinal(ownerId, year),
        ]);
        if (!row) {
          return null;
        }
        const final = finalRow && storedFinalModel(finalRow);
        if (version === 'FINAL') {
          return final ? documentInfo(final, 'FINAL', finalRow) : null;
        }
        assertDocumentYear(year);
        const draft = buildDocument(
          await loadDocumentInput(injector, { ownerId, year, settings: storedSettings(row) }),
        );
        return documentInfo(
          draft,
          'DRAFT',
          finalRow,
          final ? differsFromFinal(draft, final) : null,
        );
      } catch (error) {
        throw errorSimplifier(`Failed to build the tax adjustment document of ${year}`, error);
      }
    },
  },
  Mutation: {
    saveTaxAdjustmentDocumentSettings: async (
      _,
      { year, ownerId: requestedOwnerId, settings: settingsJson, expectedUpdatedAt },
      context,
    ) => {
      const { injector } = context;
      try {
        const ownerId = await resolveReportOwner(
          injector,
          requestedOwnerId,
          'write',
          DOCUMENT_ACCESS,
        );
        assertDocumentYear(year);
        const sent = parseSettingsArgument(settingsJson);
        // A request that carries the agent header is an AI agent's (`X-Agent-Client`).
        const byAgent = agentClientOf((context as { request?: Request }).request) !== null;
        const row = await injector.get(TaxAdjustmentDocumentProvider).saveSettings({
          ownerId,
          year,
          expectedUpdatedAt,
          // Compared with the row as the save's own transaction holds it.
          settings: stored =>
            byAgent
              ? settingsOrRefusal(
                  settingsAnAgentMaySave(sent, stored ? storedSettings(stored) : null),
                )
              : sent,
        });
        return await settingsInfo(injector, ownerId, year, row);
      } catch (error) {
        throw errorSimplifier(
          `Failed to save the tax adjustment document settings of ${year}`,
          error,
        );
      }
    },
    initializeTaxAdjustmentDocumentSettings: async (
      _,
      { year, ownerId: requestedOwnerId, fromYear, fromStandardText },
      { injector },
    ) => {
      try {
        const ownerId = await resolveReportOwner(
          injector,
          requestedOwnerId,
          'write',
          DOCUMENT_ACCESS,
        );
        assertDocumentYear(year);
        const row = await injector.get(TaxAdjustmentDocumentProvider).initializeSettings({
          ownerId,
          year,
          fromYear,
          fromStandardText: fromStandardText === true,
          prepare: source =>
            settingsOrRefusal(
              validateDocumentSettings(
                source ? settingsForAnotherYear(source) : starterDocumentSettings(),
              ),
            ),
        });
        return await settingsInfo(injector, ownerId, year, row);
      } catch (error) {
        throw errorSimplifier(
          `Failed to initialize the tax adjustment document settings of ${year}`,
          error,
        );
      }
    },
    finalizeTaxAdjustmentDocument: async (
      _,
      { year, ownerId: requestedOwnerId, reason },
      { injector },
    ) => {
      try {
        const ownerId = await resolveReportOwner(
          injector,
          requestedOwnerId,
          'write',
          DOCUMENT_ACCESS,
        );
        assertDocumentYear(year);
        const provider = injector.get(TaxAdjustmentDocumentProvider);
        const noSettings = () =>
          new GraphQLError(
            `The tax adjustment document of ${year} has no settings, so there is nothing to finalize; start them with initializeTaxAdjustmentDocumentSettings.`,
            { extensions: { code: 'BAD_USER_INPUT' } },
          );
        const saved = await provider.getByYear(ownerId, year);
        if (!saved) {
          throw noSettings();
        }

        // The final copy this request would replace, to see that no other request finalized the
        // year while this one computed.
        const finalBefore = await provider.getFinal(ownerId, year);

        // The document is computed as the query computes it, before the transaction opens.
        const model = buildDocument(
          await loadDocumentInput(injector, { ownerId, year, settings: storedSettings(saved) }),
        );
        const failed = model.checks.filter(check => check.status === 'FAIL').map(({ key }) => key);
        const typedReason = reason?.trim() || null;
        const beforePeriodEnd = todayTimelessDate() <= model.periodEnd;
        // A year that has not ended has books that are not whole.
        if (beforePeriodEnd && !typedReason) {
          throw new GraphQLError(
            `The year ${year} has not ended: its tax adjustment document is for the year that ends on ${model.periodEnd}. Finalize it after that day, or give a reason to finalize it now.`,
            { extensions: { code: 'BAD_USER_INPUT' } },
          );
        }
        if (failed.length > 0 && !typedReason) {
          throw new GraphQLError(
            `The tax adjustment document of ${year} has checks that fail (${failed.join(', ')}); fix them, or give a reason to finalize the document as it is.`,
            { extensions: { code: 'BAD_USER_INPUT' } },
          );
        }
        const userId = await getActingUserId(injector);

        const final = await injector.get(TenantAwareDBClient).transaction(async client => {
          // The settings row is the year's lock: two finalizings of a year follow each other.
          const locked = await provider.getByYearForUpdate(ownerId, year, client);
          if (!locked) {
            throw noSettings();
          }
          // What was computed above is the document of the year as it was read above.
          const replaced = await provider.getFinal(ownerId, year, client);
          const conflict = finalizeConflict(
            { settings: saved.settings, finalId: finalBefore?.id ?? null },
            { settings: locked.settings, finalId: replaced?.id ?? null },
          );
          if (conflict === 'settings') {
            throw new GraphQLError(
              `The settings of the tax adjustment document of ${year} were changed while the year was being finalized; finalize it again.`,
            );
          }
          if (conflict === 'finalized') {
            throw new GraphQLError(
              `The tax adjustment document of ${year} was finalized by another request while the year was being finalized; read it and finalize it again if needed.`,
            );
          }
          const stored = await provider.storeFinal(
            { ownerId, year, model, finalizedBy: userId, reason: typedReason },
            client,
          );
          await injector
            .get(AnnualAuditProvider)
            .completeStep({ ownerId, year, stepId: ANNUAL_AUDIT_TAX_REPORT_STEP }, client);
          await injector.get(AuditLogsProvider).log(
            {
              ownerId,
              userId: userId ?? undefined,
              action: replaced
                ? 'TAX_ADJUSTMENT_DOCUMENT_FINAL_REPLACED'
                : 'TAX_ADJUSTMENT_DOCUMENT_FINALIZED',
              entity: 'TaxAdjustmentDocument',
              entityId: `${ownerId}:${year}`,
              details: {
                year,
                finalId: stored.id,
                failedChecks: failed,
                ...(beforePeriodEnd ? { beforePeriodEnd: true } : {}),
                ...(typedReason ? { reason: typedReason } : {}),
                ...(replaced
                  ? {
                      replaced: {
                        finalId: replaced.id,
                        finalizedAt: replaced.finalized_at,
                        finalizedBy: replaced.finalized_by,
                        reason: replaced.finalize_reason,
                      },
                    }
                  : {}),
              },
            },
            client,
          );
          return stored;
        });
        return documentInfo(model, 'FINAL', final);
      } catch (error) {
        throw errorSimplifier(`Failed to finalize the tax adjustment document of ${year}`, error);
      }
    },
  },
};
