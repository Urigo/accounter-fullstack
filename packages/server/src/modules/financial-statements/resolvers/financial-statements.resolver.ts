import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { errorSimplifier } from '../../../shared/errors.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { resolveReportOwner } from '../../auth/helpers/report-owner.helper.js';
import { linkRowsToTemplate } from '../helpers/link-rows.helper.js';
import {
  settingsForAnotherYear,
  validateStatementsSettings,
  type StatementsSettings,
} from '../helpers/settings.helper.js';
import { starterStatementsSettings } from '../helpers/starter-settings.helper.js';
import { buildStatements } from '../helpers/statements-builder.helper.js';
import { loadStatementsInput } from '../helpers/statements-data.helper.js';
import type { ModelBlock, ModelRow, StatementsModel } from '../helpers/statements-model.helper.js';
import { loadStatementTemplateNames, loadStatementTemplates } from '../helpers/templates.helper.js';
import {
  FinancialStatementsProvider,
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
      };
    case 'breakdown':
      return {
        __typename: 'FinancialStatementsBreakdownBlock' as const,
        rows: block.rows.map(statementRow),
        total: statementRow(block.total),
      };
  }
}

/** The GraphQL `FinancialStatements` of a computed document. */
function statementsInfo(model: StatementsModel, row: FinancialStatementsRow) {
  return {
    id: `${model.ownerId}:${model.year}`,
    version: model.version,
    ownerId: model.ownerId,
    year: model.year,
    // A draft on every read: the finalized copy is not served yet.
    status: 'DRAFT' as const,
    finalizedAt: row.finalized_at ?? null,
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
    financialStatements: async (_, { year, ownerId: requestedOwnerId }, context, info) => {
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
        const input = await loadStatementsInput(context, info, {
          ownerId,
          year,
          settings: storedSettings(row),
        });
        return statementsInfo(buildStatements(input), row);
      } catch (error) {
        throw errorSimplifier(`Failed to build the financial statements of ${year}`, error);
      }
    },
  },
  Mutation: {
    saveFinancialStatementsSettings: async (
      _,
      { year, ownerId: requestedOwnerId, settings: settingsJson },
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
        const settings = parseSettingsArgument(settingsJson);
        const row = await injector
          .get(FinancialStatementsProvider)
          .saveSettings({ ownerId, year, settings });
        return await settingsInfo(injector, ownerId, year, row);
      } catch (error) {
        throw errorSimplifier(`Failed to save the financial statements settings of ${year}`, error);
      }
    },
    initializeFinancialStatementsSettings: async (
      _,
      { year, ownerId: requestedOwnerId, fromYear },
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
          prepare: source =>
            settingsOrRefusal(
              linkRowsToTemplate(
                source ? settingsForAnotherYear(source) : starterStatementsSettings(),
                templates,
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
  },
};
