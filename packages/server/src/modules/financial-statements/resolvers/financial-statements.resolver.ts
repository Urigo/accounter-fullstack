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
import { settingsAnAgentMaySave } from '../helpers/agent-settings.helper.js';
import {
  differsFromFinal,
  differsFromFinalByRounding,
  finalizeConflict,
  statementsId,
} from '../helpers/final-model.helper.js';
import { linkRowsToTemplate } from '../helpers/link-rows.helper.js';
import {
  settingsForAnotherYear,
  validateStatementsSettings,
  type StatementsSettings,
} from '../helpers/settings.helper.js';
import {
  STARTER_LINK_NAMES,
  starterStatementsSettings,
} from '../helpers/starter-settings.helper.js';
import { buildStatements } from '../helpers/statements-builder.helper.js';
import { loadStatementsInput } from '../helpers/statements-data.helper.js';
import type { ModelBlock, ModelRow, StatementsModel } from '../helpers/statements-model.helper.js';
import { loadStatementTemplateNames, loadStatementTemplates } from '../helpers/templates.helper.js';
import {
  FinancialStatementsProvider,
  storedFinalModel,
  storedSettings,
  type FinancialStatementsRow,
} from '../providers/financial-statements.provider.js';
import type { FinancialStatementsModule } from '../types.js';

/**
 * Who may read and change a business's financial statements: the roles of the annual audit. The
 * typeDefs' `@requiresAnyRole` directive repeats this list as a literal and must be kept in sync
 * with it.
 */
const FINANCIAL_STATEMENTS_ACCESS = {
  allowedRoles: ['business_owner', 'accountant'],
  subject: 'financial statements',
};

const FIRST_YEAR = 1990;
const LAST_YEAR = 2100;

function assertStatementsYear(year: number): void {
  if (year < FIRST_YEAR || year > LAST_YEAR) {
    throw new GraphQLError(
      `Invalid year ${year}: financial statements are kept for the years ${FIRST_YEAR} to ${LAST_YEAR}.`,
      { extensions: { code: 'BAD_USER_INPUT' } },
    );
  }
}

/** The settings a person sent, or a refusal that lists every problem, one sentence per line. */
function settingsOrRefusal(raw: unknown): StatementsSettings {
  const { settings, errors } = validateStatementsSettings(raw);
  if (!settings) {
    throw new GraphQLError(errors.join('\n'), { extensions: { code: 'BAD_USER_INPUT' } });
  }
  return settings;
}

function parseSettingsArgument(json: string): StatementsSettings {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new GraphQLError('The financial statements settings are not valid JSON.', {
      extensions: { code: 'BAD_USER_INPUT' },
    });
  }
  return settingsOrRefusal(raw);
}

/**
 * The GraphQL `FinancialStatementsSettings` of a business and year. `saved` is the year's row when
 * the caller already holds it (null: the year has none); omitted, it is read.
 */
async function settingsInfo(
  injector: Injector,
  ownerId: string,
  year: number,
  saved?: FinancialStatementsRow | null,
) {
  const provider = injector.get(FinancialStatementsProvider);
  const row = saved === undefined ? await provider.getByYear(ownerId, year) : saved;
  const settings = row ? storedSettings(row) : null;
  const [earlier, templates] = await Promise.all([
    provider.getLatestBefore(ownerId, year),
    loadStatementTemplateNames(injector, ownerId, year, settings?.templates),
  ]);
  return {
    id: `${ownerId}:${year}`,
    ownerId,
    year,
    settings: settings ? JSON.stringify(settings) : null,
    inheritFromYear: earlier?.year ?? null,
    balanceSheetTemplateName: templates.balanceSheet,
    profitAndLossTemplateName: templates.profitAndLoss,
    finalizedAt: row?.finalized_at ?? null,
    updatedAt: row?.updated_at ?? null,
  };
}

const ROW_KINDS = {
  heading: 'HEADING',
  item: 'ITEM',
  subtotal: 'SUBTOTAL',
  total: 'TOTAL',
  noteRow: 'NOTE_ROW',
} as const;

const PRIOR_SOURCES = { finalized: 'FINALIZED', books: 'BOOKS', none: 'NONE' } as const;

const statementRow = (row: ModelRow) => ({ ...row, kind: ROW_KINDS[row.kind] });

function noteBlock(block: ModelBlock) {
  switch (block.type) {
    case 'text':
      return {
        __typename: 'FinancialStatementsTextBlock' as const,
        paragraphs: block.paragraphs,
      };
    case 'table':
      return {
        __typename: 'FinancialStatementsTableBlock' as const,
        columns: block.columns,
        tableRows: block.rows,
        totalRow: block.totalRow,
        headerGroups: block.headerGroups,
      };
    case 'breakdown':
      return {
        __typename: 'FinancialStatementsBreakdownBlock' as const,
        rows: block.rows.map(statementRow),
        total: statementRow(block.total),
      };
  }
}

/** The annual audit step that stands for the financial statements. */
const ANNUAL_AUDIT_STATEMENTS_STEP = '12';

/**
 * The GraphQL `FinancialStatements` of a document: the draft as computed now, or the final copy
 * the year's row stores.
 *
 * @param final on a draft, the final copy of the year it is compared with; null without one
 */
function statementsInfo(
  model: StatementsModel,
  row: FinancialStatementsRow,
  status: 'DRAFT' | 'FINAL',
  final: StatementsModel | null = null,
) {
  return {
    // Two documents to a client that stores objects by id: the draft and the final copy.
    id: statementsId(model.ownerId, model.year, status),
    version: model.version,
    ownerId: model.ownerId,
    year: model.year,
    status,
    finalizedAt: row.finalized_at ?? null,
    finalizeReason: row.finalize_reason ?? null,
    differsFromFinal: final && differsFromFinal(model, final),
    differsFromFinalByRounding: final && differsFromFinalByRounding(model, final),
    periodEnd: model.periodEnd as TimelessDateString,
    priorPeriodEnd: model.priorPeriodEnd as TimelessDateString,
    company: model.company,
    balanceSheetTemplateName: model.templates.balanceSheet,
    profitAndLossTemplateName: model.templates.profitAndLoss,
    hasComparatives: model.hasComparatives,
    priorSource: PRIOR_SOURCES[model.priorSource],
    titles: model.titles,
    contents: model.contents,
    balanceSheet: { rows: model.balanceSheet.rows.map(statementRow) },
    profitAndLoss: { rows: model.profitAndLoss.rows.map(statementRow) },
    retainedEarnings: model.retainedEarnings && {
      title: model.retainedEarnings.title,
      rows: model.retainedEarnings.rows.map(statementRow),
      dividendInBrackets: model.retainedEarnings.dividendInBrackets,
    },
    notes: model.notes.map(note => ({ ...note, blocks: note.blocks.map(noteBlock) })),
    auditorReport: model.auditorReport && {
      ...model.auditorReport,
      date: model.auditorReport.date as TimelessDateString | null,
    },
    approval: {
      date: model.approval.date as TimelessDateString | null,
      signatories: model.approval.signatories,
    },
    footnotes: model.footnotes,
    integralNotesLine: model.integralNotesLine,
    checks: model.checks,
  };
}

export const financialStatementsResolvers: FinancialStatementsModule.Resolvers = {
  Query: {
    financialStatementsSettings: async (_, { year, ownerId: requestedOwnerId }, { injector }) => {
      try {
        const ownerId = await resolveReportOwner(
          injector,
          requestedOwnerId,
          'read',
          FINANCIAL_STATEMENTS_ACCESS,
        );
        return await settingsInfo(injector, ownerId, year);
      } catch (error) {
        throw errorSimplifier(`Failed to get the financial statements settings of ${year}`, error);
      }
    },
    financialStatements: async (_, { year, ownerId: requestedOwnerId, version }, context, info) => {
      const { injector } = context;
      try {
        const ownerId = await resolveReportOwner(
          injector,
          requestedOwnerId,
          'read',
          FINANCIAL_STATEMENTS_ACCESS,
        );
        const row = await injector.get(FinancialStatementsProvider).getByYear(ownerId, year);
        if (!row) {
          return null;
        }
        const final = storedFinalModel(row);
        if (version === 'FINAL') {
          return final && statementsInfo(final, row, 'FINAL');
        }
        const input = await loadStatementsInput(context, info, {
          ownerId,
          year,
          settings: storedSettings(row),
        });
        const draft = buildStatements(input);
        return statementsInfo(draft, row, 'DRAFT', final);
      } catch (error) {
        throw errorSimplifier(`Failed to build the financial statements of ${year}`, error);
      }
    },
  },
  Mutation: {
    saveFinancialStatementsSettings: async (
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
          FINANCIAL_STATEMENTS_ACCESS,
        );
        assertStatementsYear(year);
        const sent = parseSettingsArgument(settingsJson);
        // A request that carries the agent header is an AI agent's (`X-Agent-Client`).
        const byAgent = agentClientOf((context as { request?: Request }).request) !== null;
        const row = await injector.get(FinancialStatementsProvider).saveSettings({
          ownerId,
          year,
          expectedUpdatedAt,
          // Compared with the row as the save's own transaction holds it.
          settings: stored => {
            if (!byAgent) {
              return sent;
            }
            const allowed = settingsAnAgentMaySave(sent, stored ? storedSettings(stored) : null);
            if (!allowed.settings) {
              throw new GraphQLError(allowed.errors.join('\n'), {
                extensions: { code: 'BAD_USER_INPUT' },
              });
            }
            return allowed.settings;
          },
        });
        return await settingsInfo(injector, ownerId, year, row);
      } catch (error) {
        throw errorSimplifier(`Failed to save the financial statements settings of ${year}`, error);
      }
    },
    initializeFinancialStatementsSettings: async (
      _,
      { year, ownerId: requestedOwnerId, fromYear, fromStandardLayout },
      { injector },
    ) => {
      try {
        const ownerId = await resolveReportOwner(
          injector,
          requestedOwnerId,
          'write',
          FINANCIAL_STATEMENTS_ACCESS,
        );
        assertStatementsYear(year);
        // New settings name no templates, so the year's own ones are what the rows are linked to.
        // Read before the transaction opens: they do not depend on what it finds.
        const templates = await loadStatementTemplates(
          injector,
          ownerId,
          await loadStatementTemplateNames(injector, ownerId, year),
        );
        const row = await injector.get(FinancialStatementsProvider).initializeSettings({
          ownerId,
          year,
          fromYear,
          fromStandardLayout: fromStandardLayout === true,
          prepare: source =>
            settingsOrRefusal(
              linkRowsToTemplate(
                source ? settingsForAnotherYear(source) : starterStatementsSettings(),
                templates,
                STARTER_LINK_NAMES,
              ),
            ),
        });
        return await settingsInfo(injector, ownerId, year, row);
      } catch (error) {
        throw errorSimplifier(
          `Failed to initialize the financial statements settings of ${year}`,
          error,
        );
      }
    },
    finalizeFinancialStatements: async (
      _,
      { year, ownerId: requestedOwnerId, reason },
      context,
      info,
    ) => {
      const { injector } = context;
      try {
        const ownerId = await resolveReportOwner(
          injector,
          requestedOwnerId,
          'write',
          FINANCIAL_STATEMENTS_ACCESS,
        );
        assertStatementsYear(year);
        const provider = injector.get(FinancialStatementsProvider);
        const noSettings = () =>
          new GraphQLError(
            `The financial statements of ${year} have no settings, so there is nothing to finalize; start them with initializeFinancialStatementsSettings.`,
            { extensions: { code: 'BAD_USER_INPUT' } },
          );
        const saved = await provider.getByYear(ownerId, year);
        if (!saved) {
          throw noSettings();
        }

        // The document is computed as the query computes it, before the transaction opens.
        const input = await loadStatementsInput(context, info, {
          ownerId,
          year,
          settings: storedSettings(saved),
        });
        const model = buildStatements(input);
        const failed = model.checks.filter(check => check.status === 'FAIL').map(({ key }) => key);
        const typedReason = reason?.trim() || null;
        // A year that has not ended has books that are not whole: its statements are as of a day
        // that has not come. The same reason that lets a failing check through lets this through.
        if (todayTimelessDate() <= model.periodEnd && !typedReason) {
          throw new GraphQLError(
            `The year ${year} has not ended: its financial statements are as of ${model.periodEnd}. Finalize them after that day, or give a reason to finalize them now.`,
            { extensions: { code: 'BAD_USER_INPUT' } },
          );
        }
        if (failed.length > 0 && !typedReason) {
          throw new GraphQLError(
            `The financial statements of ${year} have checks that fail (${failed.join(', ')}); fix them, or give a reason to finalize the statements as they are.`,
            { extensions: { code: 'BAD_USER_INPUT' } },
          );
        }
        const userId = await getActingUserId(injector);

        const row = await injector.get(TenantAwareDBClient).transaction(async client => {
          const locked = await provider.getByYearForUpdate(ownerId, year, client);
          if (!locked) {
            throw noSettings();
          }
          // What was computed above is the document of the row read above.
          const conflict = finalizeConflict(saved, locked);
          if (conflict === 'settings') {
            throw new GraphQLError(
              `The settings of the financial statements of ${year} were changed while the year was being finalized; finalize it again.`,
            );
          }
          if (conflict === 'finalized') {
            throw new GraphQLError(
              `The financial statements of ${year} were finalized by another request while the year was being finalized; read them and finalize it again if needed.`,
            );
          }
          const finalized = await provider.storeFinalModel(
            { ownerId, year, model, finalizedBy: userId, reason: typedReason },
            client,
          );
          await injector
            .get(AnnualAuditProvider)
            .completeStep({ ownerId, year, stepId: ANNUAL_AUDIT_STATEMENTS_STEP }, client);
          await injector.get(AuditLogsProvider).log(
            {
              ownerId,
              userId: userId ?? undefined,
              action: locked.finalized_at
                ? 'FINANCIAL_STATEMENTS_FINAL_REPLACED'
                : 'FINANCIAL_STATEMENTS_FINALIZED',
              entity: 'FinancialStatements',
              entityId: `${ownerId}:${year}`,
              details: {
                year,
                failedChecks: failed,
                ...(todayTimelessDate() <= model.periodEnd ? { beforePeriodEnd: true } : {}),
                ...(typedReason ? { reason: typedReason } : {}),
                ...(locked.finalized_at
                  ? {
                      replaced: {
                        finalizedAt: locked.finalized_at,
                        finalizedBy: locked.finalized_by,
                        reason: locked.finalize_reason,
                      },
                    }
                  : {}),
              },
            },
            client,
          );
          return finalized;
        });
        return statementsInfo(model, row, 'FINAL');
      } catch (error) {
        throw errorSimplifier(`Failed to finalize the financial statements of ${year}`, error);
      }
    },
  },
};
