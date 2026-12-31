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
import { assertFileTakesForm1323 } from '../../report-1214/helpers/report-1214-finalize-guard.helper.js';
import { loadAnnualTaxData } from '../../reports/helpers/annual-tax-data.helper.js';
import { differsFromFinal, parseStoredReport1323 } from '../helpers/final-model.helper.js';
import { loadReport1323Source } from '../helpers/report-1323-input.helper.js';
import {
  applyReport1323Change,
  buildReport1323,
  type Report1323Model,
  type TaxComputationRead,
} from '../helpers/report-1323.helper.js';
import { Report1323Provider, type Report1323FinalRow } from '../providers/report-1323.provider.js';
import type { Report_1323Module, Report1323Proto } from '../types.js';

const { log } = getLogger(import.meta.url);

/**
 * Who may read and change a business's form 1323. The typeDefs' `@requiresAnyRole` directives
 * repeat this list as a literal and must be kept in sync with it.
 */
const REPORT_1323_ACCESS = {
  allowedRoles: ['business_owner', 'accountant'],
  subject: 'form 1323 data',
};

/** The first year of forms 1322, which the sales and the capital loss of the form come from */
const FIRST_YEAR = 2006;
const LAST_YEAR = 2100;

function assertYear(year: number): void {
  if (!Number.isInteger(year) || year < FIRST_YEAR || year > LAST_YEAR) {
    throw new GraphQLError(
      `Invalid year ${year}: form 1323 is kept for the years ${FIRST_YEAR} to ${LAST_YEAR}`,
      { extensions: { code: 'BAD_USER_INPUT' } },
    );
  }
}

/** The form a final row stores. A copy that cannot be read is refused: part of it would mislead */
function storedModel(row: Report1323FinalRow): Report1323Model {
  const model = parseStoredReport1323(row.final_model);
  if (!model) {
    throw new GraphQLError(
      `The finalized form 1323 of ${row.year} is stored in a way this version cannot read`,
    );
  }
  return model;
}

/**
 * All that the form is computed from but the typed values. A year whose tax computation fails still
 * has its form; a check says that nothing was compared.
 */
async function loadData(injector: Injector, ownerId: string, year: number) {
  const [source, taxComputation] = await Promise.all([
    loadReport1323Source(injector, { ownerId, year }),
    loadAnnualTaxData(injector, ownerId, year).then(
      ({ taxAmounts }): TaxComputationRead => taxAmounts,
      (error: unknown): TaxComputationRead => {
        log('warn', 'report-1323-tax-computation-unavailable', {
          year,
          error: serializeError(error),
        });
        return 'UNAVAILABLE';
      },
    ),
  ]);
  return { ownerId, year, ...source, taxComputation };
}

async function toProto(
  injector: Injector,
  model: Report1323Model,
  status: Report1323Proto['status'],
  final: Report1323FinalRow | undefined,
): Promise<Report1323Proto> {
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

const protoId = ({ model, status }: Report1323Proto) =>
  `${model.ownerId}:${model.year}${status === 'FINAL' ? ':final' : ''}`;

export const report1323Resolvers: Report_1323Module.Resolvers = {
  Query: {
    report1323: async (_, { year, ownerId: requestedOwnerId, version }, { injector }) => {
      try {
        const ownerId = await resolveReportOwner(
          injector,
          requestedOwnerId,
          'read',
          REPORT_1323_ACCESS,
        );
        assertYear(year);
        const provider = injector.get(Report1323Provider);
        if (version === 'FINAL') {
          const final = await provider.getFinal(ownerId, year);
          return final ? await toProto(injector, storedModel(final), 'FINAL', final) : null;
        }
        const [final, cells, data] = await Promise.all([
          provider.getFinal(ownerId, year),
          provider.getCells(ownerId, year),
          loadData(injector, ownerId, year),
        ]);
        const model = buildReport1323({ ...data, cells: cells ?? {} });
        return await toProto(injector, model, 'DRAFT', final);
      } catch (error) {
        throw errorSimplifier(`Failed to compute form 1323 of ${year}`, error);
      }
    },
  },
  Mutation: {
    updateReport1323: async (_, { year, ownerId: requestedOwnerId, input }, { injector }) => {
      try {
        const ownerId = await resolveReportOwner(
          injector,
          requestedOwnerId,
          'write',
          REPORT_1323_ACCESS,
        );
        assertYear(year);
        const provider = injector.get(Report1323Provider);
        // read before the transaction opens: each typed value is stored with the figure it covers
        const data = await loadData(injector, ownerId, year);
        const cells = await provider.changeCells({
          ownerId,
          year,
          change: stored => applyReport1323Change(stored, input.cells, data.input),
        });
        const final = await provider.getFinal(ownerId, year);
        const model = buildReport1323({ ...data, cells });
        return await toProto(injector, model, 'DRAFT', final);
      } catch (error) {
        throw errorSimplifier(`Failed to change form 1323 of ${year}`, error);
      }
    },
    finalizeReport1323: async (_, { year, ownerId: requestedOwnerId, reason }, { injector }) => {
      try {
        const ownerId = await resolveReportOwner(
          injector,
          requestedOwnerId,
          'write',
          REPORT_1323_ACCESS,
        );
        assertYear(year);
        const provider = injector.get(Report1323Provider);
        // the form is computed before the transaction opens; inside it, the typed values must still
        // be those it was computed with, and the year not finalized
        const [finalBefore, stored, data] = await Promise.all([
          provider.getFinal(ownerId, year),
          provider.getCells(ownerId, year),
          loadData(injector, ownerId, year),
        ]);
        const cells = stored ?? {};
        if (finalBefore) {
          throw new GraphQLError(
            `The form 1323 of ${year} is already final, and can't be finalized again`,
            { extensions: { code: 'REPORT_FINALIZED' } },
          );
        }
        const model = buildReport1323({ ...data, cells });
        // an empty final copy would close the year to income that is read or typed later
        if (!model.hasContent) {
          throw new GraphQLError(
            `The form 1323 of ${year} has no income, tax or loss from abroad, so there is nothing to finalize`,
            { extensions: { code: 'BAD_USER_INPUT' } },
          );
        }
        // a final copy cannot be mended, so no reason lets such a form through
        assertFileTakesForm1323(year, model.form);
        const typedReason = reason?.trim() || null;
        const failed = model.checks.filter(check => check.status === 'FAIL').map(({ key }) => key);
        const beforeYearEnd = todayTimelessDate() <= endOfTimelessYear(year);
        if (beforeYearEnd && !typedReason) {
          throw new GraphQLError(
            `The year ${year} has not ended. Finalize its form 1323 after it ends, or give a reason to finalize it now`,
            { extensions: { code: 'BAD_USER_INPUT' } },
          );
        }
        if (failed.length > 0 && !typedReason) {
          throw new GraphQLError(
            `The form 1323 of ${year} has checks that fail (${failed.join(', ')}). Fix them, or give a reason to finalize the form as it is`,
            { extensions: { code: 'BAD_USER_INPUT' } },
          );
        }
        const userId = await getActingUserId(injector);

        const final = await injector.get(TenantAwareDBClient).transaction(async client => {
          // the year's row of typed values is its lock: two finalizings of a year follow each other
          const locked = await provider.lockCells(ownerId, year, client);
          if (
            !isDeepStrictEqual(locked, cells) ||
            (await provider.getFinal(ownerId, year, client))
          ) {
            throw new GraphQLError(
              `The form 1323 of ${year} was changed or finalized by someone else meanwhile. Look at it again, then finalize`,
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
              action: 'REPORT_1323_FINALIZED',
              entity: 'Report1323',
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
        throw errorSimplifier(`Failed to finalize form 1323 of ${year}`, error);
      }
    },
  },
  Report1323: {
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
    hasContent: ({ model }) => model.hasContent,
    amounts: proto =>
      proto.model.form.amounts.map(amount => ({
        ...amount,
        id: `${protoId(proto)}:${amount.field}`,
      })),
    otherIncomeDescription: ({ model }) => model.form.otherIncomeDescription,
    refundDeclared: ({ model }) => model.form.refundDeclared,
    foreignTaxCredit: ({ model }) => model.foreignTaxCredit,
    checks: ({ model }) => model.checks,
    changedCells: ({ model }) => model.changedCells,
    unusedCells: ({ model }) => model.unusedCells,
  },
};
