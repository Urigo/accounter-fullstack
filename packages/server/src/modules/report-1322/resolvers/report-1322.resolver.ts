import { isDeepStrictEqual } from 'node:util';
import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { getLogger, serializeError } from '../../../observability/log.js';
import { errorSimplifier } from '../../../shared/errors.js';
import { todayTimelessDate } from '../../../shared/helpers/tenant-timezone.js';
import { endOfTimelessYear } from '../../../shared/helpers/timeless-date.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { getActingUserId } from '../../auth/helpers/acting-user.helper.js';
import { resolveReportOwner } from '../../auth/helpers/report-owner.helper.js';
import { ScopeProvider } from '../../auth/providers/scope.provider.js';
import { AuditLogsProvider } from '../../common/providers/audit-logs.provider.js';
import { isYearLocked } from '../../ledger/helpers/ledger-lock-date.helper.js';
import { assertFileTakesForms1322 } from '../../report-1214/helpers/report-1214-finalize-guard.helper.js';
import { loadAnnualTaxData } from '../../reports/helpers/annual-tax-data.helper.js';
import { differsFromFinal, parseStoredReport1322 } from '../helpers/final-model.helper.js';
import { loadReport1322Data } from '../helpers/report-1322-data.helper.js';
import { applyReport1322Change } from '../helpers/report-1322-settings.helper.js';
import {
  buildReport1322,
  DEFAULT_REPORT_1322_SETTINGS,
  unusedCellsOf,
  type Report1322Model,
} from '../helpers/report-1322.helper.js';
import { compareWithTaxReport } from '../helpers/tax-report-comparison.helper.js';
import { Report1322Provider, type Report1322FinalRow } from '../providers/report-1322.provider.js';
import type { Report_1322Module, Report1322Proto } from '../types.js';

const { log } = getLogger(import.meta.url);

/**
 * Who may read and change a business's forms 1322. The typeDefs' `@requiresAnyRole` directives
 * repeat this list as a literal and must be kept in sync with it.
 */
const REPORT_1322_ACCESS = {
  allowedRoles: ['business_owner', 'accountant'],
  subject: 'form 1322 data',
};

/** Securities bought from 2006 on are what form 1325 is for, so no earlier year has these forms */
const FIRST_YEAR = 2006;
const LAST_YEAR = 2100;

function assertYear(year: number): void {
  if (!Number.isInteger(year) || year < FIRST_YEAR || year > LAST_YEAR) {
    throw new GraphQLError(
      `Invalid year ${year}: forms 1322 and 1325 are kept for the years ${FIRST_YEAR} to ${LAST_YEAR}`,
      { extensions: { code: 'BAD_USER_INPUT' } },
    );
  }
}

/** The forms a final row stores. A copy that cannot be read is refused: part of it would mislead */
function storedModel(row: Report1322FinalRow): Report1322Model {
  const model = parseStoredReport1322(row.final_model);
  if (!model) {
    throw new GraphQLError(
      `The finalized forms 1322 of ${row.year} are stored in a form this version cannot read`,
    );
  }
  return model;
}

async function toProto(
  injector: Injector,
  model: Report1322Model,
  status: Report1322Proto['status'],
  final: Report1322FinalRow | undefined,
): Promise<Report1322Proto> {
  const lockDate = await injector
    .get(ScopeProvider)
    .getBusinessPreference(model.ownerId, 'ledgerLock');
  return {
    model,
    status,
    finalizedAt: final?.finalized_at ?? null,
    finalizeReason: final?.finalize_reason ?? null,
    differsFromFinal:
      status === 'DRAFT' && final ? differsFromFinal(model, storedModel(final)) : null,
    isYearLocked: isYearLocked(endOfTimelessYear(model.year), lockDate),
  };
}

const protoId = ({ model, status }: Report1322Proto) =>
  `${model.ownerId}:${model.year}${status === 'FINAL' ? ':final' : ''}`;

export const report1322Resolvers: Report_1322Module.Resolvers = {
  Query: {
    report1322: async (_, { year, ownerId: requestedOwnerId, version }, { injector }) => {
      try {
        const ownerId = await resolveReportOwner(
          injector,
          requestedOwnerId,
          'read',
          REPORT_1322_ACCESS,
        );
        assertYear(year);
        const provider = injector.get(Report1322Provider);
        if (version === 'FINAL') {
          const final = await provider.getFinal(ownerId, year);
          return final ? await toProto(injector, storedModel(final), 'FINAL', final) : null;
        }
        const [final, settings, data] = await Promise.all([
          provider.getFinal(ownerId, year),
          provider.getSettings(ownerId, year),
          loadReport1322Data(injector, { ownerId, year }),
        ]);
        const model = buildReport1322({
          ...data,
          settings: settings ?? DEFAULT_REPORT_1322_SETTINGS,
        });
        return await toProto(injector, model, 'DRAFT', final);
      } catch (error) {
        throw errorSimplifier(`Failed to compute forms 1322 of ${year}`, error);
      }
    },
  },
  Mutation: {
    updateReport1322: async (_, { year, ownerId: requestedOwnerId, input }, { injector }) => {
      try {
        const ownerId = await resolveReportOwner(
          injector,
          requestedOwnerId,
          'write',
          REPORT_1322_ACCESS,
        );
        assertYear(year);
        const provider = injector.get(Report1322Provider);
        // read before the transaction opens: each typed value is stored with the figure it covers
        const data = await loadReport1322Data(injector, { ownerId, year });
        const settings = await provider.changeSettings({
          ownerId,
          year,
          change: stored => applyReport1322Change(stored, input, data.input),
        });
        const final = await provider.getFinal(ownerId, year);
        const model = buildReport1322({ ...data, settings });
        return await toProto(injector, model, 'DRAFT', final);
      } catch (error) {
        throw errorSimplifier(`Failed to change forms 1322 of ${year}`, error);
      }
    },
    finalizeReport1322: async (_, { year, ownerId: requestedOwnerId, reason }, { injector }) => {
      try {
        const ownerId = await resolveReportOwner(
          injector,
          requestedOwnerId,
          'write',
          REPORT_1322_ACCESS,
        );
        assertYear(year);
        const provider = injector.get(Report1322Provider);
        // the forms are computed before the transaction opens; inside it, the settings must still be
        // those they were computed with, and the year not finalized
        const [finalBefore, stored, data] = await Promise.all([
          provider.getFinal(ownerId, year),
          provider.getSettings(ownerId, year),
          loadReport1322Data(injector, { ownerId, year }),
        ]);
        const settings = stored ?? DEFAULT_REPORT_1322_SETTINGS;
        if (finalBefore) {
          throw new GraphQLError(
            `The forms 1322 and 1325 of ${year} are already final, and can't be finalized again`,
            { extensions: { code: 'REPORT_FINALIZED' } },
          );
        }
        const model = buildReport1322({ ...data, settings });
        // an empty final copy would close the year to sales that are read later
        if (model.forms.length === 0) {
          throw new GraphQLError(
            `There are no forms 1322 of ${year} to finalize: no traded securities were sold`,
            { extensions: { code: 'BAD_USER_INPUT' } },
          );
        }
        // a final copy cannot be mended, so no reason lets such a form through
        assertFileTakesForms1322(year, model.forms);
        const typedReason = reason?.trim() || null;
        const failed = model.checks.filter(check => check.status === 'FAIL').map(({ key }) => key);
        const beforeYearEnd = todayTimelessDate() <= endOfTimelessYear(year);
        if (beforeYearEnd && !typedReason) {
          throw new GraphQLError(
            `The year ${year} has not ended. Finalize its forms 1322 after it ends, or give a reason to finalize them now`,
            { extensions: { code: 'BAD_USER_INPUT' } },
          );
        }
        if (failed.length > 0 && !typedReason) {
          throw new GraphQLError(
            `The forms 1322 of ${year} have checks that fail (${failed.join(', ')}). Fix them, or give a reason to finalize the forms as they are`,
            { extensions: { code: 'BAD_USER_INPUT' } },
          );
        }
        const userId = await getActingUserId(injector);

        const final = await injector.get(TenantAwareDBClient).transaction(async client => {
          // the year's settings row is its lock: two finalizings of a year follow each other
          const locked = await provider.lockSettings(ownerId, year, client);
          if (
            !isDeepStrictEqual(locked, settings) ||
            (await provider.getFinal(ownerId, year, client))
          ) {
            throw new GraphQLError(
              `The forms 1322 of ${year} were changed or finalized by someone else meanwhile. Look at them again, then finalize`,
            );
          }
          const added = await provider.storeFinal(
            { model, finalizedBy: userId, reason: typedReason },
            client,
          );
          await injector.get(AuditLogsProvider).log(
            {
              ownerId,
              userId: userId ?? undefined,
              action: 'REPORT_1322_FINALIZED',
              entity: 'Report1322',
              entityId: `${ownerId}:${year}`,
              details: {
                year,
                finalId: added.id,
                failedChecks: failed,
                ...(beforeYearEnd ? { beforeYearEnd: true } : {}),
                ...(typedReason ? { reason: typedReason } : {}),
              },
            },
            client,
          );
          return added;
        });
        return await toProto(injector, model, 'FINAL', final);
      } catch (error) {
        throw errorSimplifier(`Failed to finalize forms 1322 of ${year}`, error);
      }
    },
  },
  Report1322: {
    id: protoId,
    ownerId: ({ model }) => model.ownerId,
    year: ({ model }) => model.year,
    status: ({ status }) => status,
    finalizedAt: ({ finalizedAt }) => finalizedAt,
    finalizeReason: ({ finalizeReason }) => finalizeReason,
    differsFromFinal: ({ differsFromFinal: differs }) => differs,
    isYearLocked: ({ isYearLocked: locked }) => locked,
    companyName: ({ model }) => model.company.name,
    taxFileNumber: ({ model }) => model.company.taxFileNumber,
    taxRate: ({ model }) => model.taxRate,
    withholdingRule: ({ model }) => model.settings.withholdingRule,
    foreignAssetRule: ({ model }) => model.settings.foreignAssetRule,
    forms: proto =>
      proto.model.forms.map(form => ({
        ...form,
        id: `${protoId(proto)}:${form.key}`,
        withholdingAccounts: form.withholdingAccounts.map(({ bank, branch, account }) => ({
          bankNumber: bank,
          branchNumber: branch,
          accountNumber: account,
        })),
        rows: form.rows.map(row => ({
          ...row,
          id: `${protoId(proto)}:${row.id}`,
          rowId: row.id,
        })),
      })),
    salesTotal: ({ model }) => model.salesTotal,
    annualTurnover: ({ model }) => model.annualTurnover,
    nonTradedSaleCount: ({ model }) => model.nonTraded.saleCount,
    nonTradedTurnover: ({ model }) => model.nonTraded.turnover,
    lossesCarriedForward: ({ model }) => model.lossesCarriedForward,
    taxReportComparison: async ({ model, status }, _, { injector }) => {
      if (status === 'FINAL') {
        return null;
      }
      const { ownerId, year } = model;
      try {
        const { taxAmounts } = await loadAnnualTaxData(injector, ownerId, year);
        return {
          id: `report-1322-tax-report:${ownerId}:${year}`,
          ...compareWithTaxReport(model, taxAmounts.securitiesCapitalResult.amount),
        };
      } catch (error) {
        // the forms do not depend on it, so a year whose tax report fails still has them
        log('warn', 'report-1322-tax-report-unavailable', { year, error: serializeError(error) });
        return null;
      }
    },
    checks: ({ model }) => model.checks,
    changedCells: ({ model }) => model.changedCells,
    unusedCells: ({ model }) => unusedCellsOf(model),
  },
};
