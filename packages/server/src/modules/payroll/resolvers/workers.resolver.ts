import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { isValidIsraeliId } from '@accounter/israeli-payroll-forms';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { createInvitationForCurrentBusiness } from '../../auth/helpers/create-invitation.helper.js';
import { BusinessUsersProvider } from '../../auth/providers/business-users.provider.js';
import { BusinessesProvider } from '../../financial-entities/providers/businesses.provider.js';
import { FinancialEntitiesProvider } from '../../financial-entities/providers/financial-entities.provider.js';
import { SalariesProvider } from '../../salaries/providers/salaries.provider.js';
import {
  currentMonth,
  monthOfDate,
  parseYearMonth,
  previousMonth,
  type YearMonth,
} from '../helpers/month.helper.js';
import {
  assertCanManagePayroll,
  assertCanReadPayroll,
  assertCanReviewPayroll,
  canReadPayroll,
} from '../helpers/payroll-access.helper.js';
import {
  fundAccountInMonth,
  taxProfileInMonth,
  workerName,
} from '../helpers/payroll-calculation.helper.js';
import type { TaxCoordinationCertificate } from '../helpers/payroll-engine.js';
import { healthFundOf } from '../helpers/payroll-forms.js';
import {
  addPensionTotals,
  buildPensionOverview,
  emptyPensionTotals,
} from '../helpers/pension-overview.helper.js';
import { EmployeeFactsProvider, type TaxProfileRow } from '../providers/employee-facts.provider.js';
import { MonthInputsProvider } from '../providers/month-inputs.provider.js';
import { PayrollAccessProvider } from '../providers/payroll-access.provider.js';
import { PayrollRunsProvider, payslipOfRow } from '../providers/payroll-runs.provider.js';
import { PayrollWorkersProvider, type WorkerRow } from '../providers/workers.provider.js';
import type { PayrollModule, PensionOverviewProto } from '../types.js';

/** The worker of the caller's business; fails when there is none. */
export async function requireWorker(injector: Injector, workerId: string): Promise<WorkerRow> {
  const ownerId = await injector.get(PayrollAccessProvider).getOwnerId();
  const worker = await injector
    .get(PayrollWorkersProvider)
    .workerByIdLoader(ownerId)
    .load(workerId);
  if (!worker) {
    throw new GraphQLError(`Worker ${workerId} not found`, { extensions: { code: 'NOT_FOUND' } });
  }
  return worker;
}

/** The caller, checked to be the business owner, and the business. */
export async function ownerOnly(injector: Injector) {
  const caller = await injector.get(PayrollAccessProvider).getCaller();
  assertCanManagePayroll(caller);
  return { caller, ownerId: caller.businessId };
}

/** The caller, checked to be the owner or the accountant, and the business. For what writes. */
export async function reviewerOnly(injector: Injector) {
  const caller = await injector.get(PayrollAccessProvider).getCaller();
  assertCanReviewPayroll(caller);
  return { caller, ownerId: caller.businessId };
}

/**
 * The caller, checked to be someone who may see the whole payroll (a reviewer, or a read-only
 * member), and the business. For queries.
 */
export async function payrollReaderOnly(injector: Injector) {
  const caller = await injector.get(PayrollAccessProvider).getCaller();
  assertCanReadPayroll(caller);
  return { caller, ownerId: caller.businessId };
}

/** A worker's sub-data is read only by a reviewer of its business or by the worker. */
async function readable(injector: Injector, worker: WorkerRow) {
  await injector.get(PayrollAccessProvider).assertCanRead(worker);
  return worker.owner_id;
}

function optionalMonth(value: string | null | undefined): YearMonth {
  return value ? parseYearMonth(value) : currentMonth();
}

export const blankToNull = (value: string | null | undefined) => {
  return value?.trim() || null;
};

function assertRate(value: number | null | undefined, name: string) {
  if (value != null && (value < 0 || value > 100)) {
    throw new GraphQLError(`${name} must be a percentage between 0 and 100`, {
      extensions: { code: 'BAD_USER_INPUT' },
    });
  }
}

/**
 * The ID number (Hebrew: תעודת זהות) as it is stored. An Israeli employee's must pass the check
 * digit, since Forms 101, 106 and 126 are refused without a valid one. Spaces and dashes are
 * dropped. Other workers may have a foreign ID, which is kept as typed.
 */
function checkedNationalId(
  nationalId: string | null | undefined,
  employmentType: string,
  stored?: string | null,
): string | null {
  const typed = blankToNull(nationalId);
  if (!typed || employmentType !== 'ISRAELI_EMPLOYEE') {
    return typed;
  }
  // an ID saved before this check must not block a change of another detail
  if (typed === stored) {
    return typed;
  }
  const digits = typed.replaceAll(/[\s-]/g, '');
  if (!isValidIsraeliId(digits)) {
    throw new GraphQLError(
      'This is not a valid Israeli ID number: check for a missing or mistyped digit',
      { extensions: { code: 'BAD_USER_INPUT' } },
    );
  }
  return digits;
}

const numberOrNull = (value: string | number | null) => (value == null ? null : Number(value));
const jsonArray = <T>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : []);

/**
 * The notes a certificate has in the tax profile version that is being replaced. Certificates have
 * no id: one with the same reference and dates is the same one.
 */
function storedCertificateNotes(
  { reference, validFrom, validTo }: TaxCoordinationCertificate,
  replaced: TaxProfileRow | undefined,
): string | null {
  const stored = jsonArray<TaxCoordinationCertificate>(replaced?.coordination_certificates).find(
    certificate =>
      (certificate.reference ?? null) === (reference ?? null) &&
      certificate.validFrom === validFrom &&
      certificate.validTo === validTo,
  );
  return stored?.notes ?? null;
}

/** Whether the worker was employed on any day of the year. */
function employedInYear(worker: WorkerRow, year: number) {
  return (
    monthOfDate(worker.start_work_date) <= `${year}-12` &&
    (!worker.end_work_date || monthOfDate(worker.end_work_date) >= `${year}-01`)
  );
}

/** The worker, unless it already has a login. */
async function requireUnlinkedWorker(injector: Injector, workerId: string): Promise<WorkerRow> {
  const worker = await requireWorker(injector, workerId);
  if (worker.user_id) {
    throw new GraphQLError('This worker already has a login', {
      extensions: { code: 'WORKER_ALREADY_LINKED' },
    });
  }
  return worker;
}

export const workersResolvers: PayrollModule.Resolvers = {
  Query: {
    workers: async (_, { filter }, { injector }) => {
      const { ownerId } = await payrollReaderOnly(injector);
      const rows = await injector.get(PayrollWorkersProvider).getWorkersByOwner(ownerId);
      const search = filter?.search?.trim().toLowerCase();
      const types = filter?.employmentTypes?.length
        ? new Set<string>(filter.employmentTypes)
        : null;
      const activeOn = filter?.activeOn ?? null;
      return rows.filter(row => {
        if (types && !types.has(row.employment_type)) {
          return false;
        }
        if (
          activeOn &&
          (row.start_work_date > activeOn || (row.end_work_date && row.end_work_date < activeOn))
        ) {
          return false;
        }
        if (search) {
          const haystack = [workerName(row), row.national_id, row.email]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          if (!haystack.includes(search)) {
            return false;
          }
        }
        return true;
      });
    },
    worker: async (_, { id }, { injector }) => {
      const { ownerId } = await payrollReaderOnly(injector);
      return (
        (await injector.get(PayrollWorkersProvider).workerByIdLoader(ownerId).load(id)) ?? null
      );
    },
    pensionOverview: async (_, { year }, { injector }): Promise<PensionOverviewProto> => {
      const { ownerId } = await payrollReaderOnly(injector);
      if (year < 2000 || year > 2100) {
        throw new GraphQLError('year is out of range', { extensions: { code: 'BAD_USER_INPUT' } });
      }
      const workers = (
        await injector.get(PayrollWorkersProvider).getWorkersByOwner(ownerId)
      ).filter(
        worker => worker.employment_type === 'ISRAELI_EMPLOYEE' && employedInYear(worker, year),
      );
      const salaryRows = await injector
        .get(SalariesProvider)
        .getSalaryRecordsByDates({ ownerId, fromDate: `${year}-01`, toDate: `${year}-12` });
      const runs = injector.get(PayrollRunsProvider);
      const facts = injector.get(EmployeeFactsProvider);
      const now = currentMonth();
      const lastClosedMonth = previousMonth(now);
      const endMonth = (`${year}-12` < now ? `${year}-12` : now) as YearMonth;

      const overviewWorkers = await Promise.all(
        workers.map(async worker => {
          const [payslipRows, funds] = await Promise.all([
            runs.finalizedPayslipsByWorkerLoader(ownerId).load(worker.business_id),
            facts.fundAccountsByWorkerLoader(ownerId).load(worker.business_id),
          ]);
          const pensionAccount = fundAccountInMonth(funds, 'PENSION', endMonth);
          const overview = buildPensionOverview({
            year,
            worker: {
              id: worker.business_id,
              startDate: worker.start_work_date,
              endDate: worker.end_work_date,
              needsPension: !!pensionAccount?.active || !!worker.pension_fund_id,
            },
            salaryRows,
            payslips: payslipRows
              .filter(row => row.month.startsWith(`${year}-`))
              .map(row => payslipOfRow(row)),
            lastClosedMonth,
          });
          return {
            ...overview,
            pensionAccount,
            trainingFundAccount: fundAccountInMonth(funds, 'TRAINING_FUND', endMonth),
          };
        }),
      );
      const totals = overviewWorkers.reduce(
        (sum, worker) => addPensionTotals(sum, worker.totals),
        emptyPensionTotals(),
      );
      return { ownerId, year, workers: overviewWorkers, totals };
    },
  },
  Mutation: {
    createWorker: async (_, { input }, { injector }) => {
      const { ownerId } = await ownerOnly(injector);
      const name = blankToNull(input.name);
      if (!input.businessId && !name) {
        throw new GraphQLError('Give either businessId or name', {
          extensions: { code: 'BAD_USER_INPUT' },
        });
      }
      if (input.endDate && input.endDate < input.startDate) {
        throw new GraphQLError('endDate is before startDate', {
          extensions: { code: 'BAD_USER_INPUT' },
        });
      }
      const nationalId = checkedNationalId(input.nationalId, input.employmentType);
      if (input.businessId) {
        const business = await injector
          .get(BusinessesProvider)
          .getBusinessByIdLoader.load(input.businessId);
        if (!business || business.owner_id !== ownerId) {
          throw new GraphQLError(`Business ${input.businessId} not found`, {
            extensions: { code: 'NOT_FOUND' },
          });
        }
      }

      // The worker's business (when created) and the worker row are one transaction.
      const workerId = await injector.get(TenantAwareDBClient).transaction(async client => {
        let businessId = input.businessId ?? null;
        if (!businessId) {
          if (!name) {
            throw new GraphQLError('Give either businessId or name', {
              extensions: { code: 'BAD_USER_INPUT' },
            });
          }
          const [entity] = await injector
            .get(FinancialEntitiesProvider)
            .insertFinancialEntity(
              { ownerId, name, type: 'business', sortCode: null, irsCode: null, isActive: true },
              client,
            );
          if (!entity) {
            throw new Error('Failed to create the worker business');
          }
          await injector.get(BusinessesProvider).insertBusiness(
            {
              id: entity.id,
              ownerId,
              country: input.country ?? 'ISR',
              email: blankToNull(input.email),
              phoneNumber: blankToNull(input.phone),
              address: blankToNull(input.address),
              governmentId: null,
              hebrewName: null,
              city: null,
              zipCode: null,
              website: null,
              exemptDealer: false,
              optionalVat: false,
              isReceiptEnough: false,
              isDocumentsOptional: false,
              suggestions: null,
              pcn874RecordTypeOverride: null,
              relatedPartyRelation: null,
              rndRole: null,
            },
            client,
          );
          businessId = entity.id;
        }
        const inserted = await injector.get(PayrollWorkersProvider).insertWorker(
          {
            businessId,
            ownerId,
            employmentType: input.employmentType,
            firstName: blankToNull(input.firstName),
            lastName: blankToNull(input.lastName),
            nationalId,
            birthDate: input.birthDate ?? null,
            gender: blankToNull(input.gender),
            email: blankToNull(input.email),
            phone: blankToNull(input.phone),
            address: blankToNull(input.address),
            israelResident: input.israelResident ?? null,
            controllingShareholder: input.controllingShareholder ?? false,
            startDate: input.startDate,
            endDate: input.endDate ?? null,
            provider: input.provider ?? (input.deelContractId ? 'DEEL' : 'NONE'),
            deelContractId: blankToNull(input.deelContractId),
            currency: input.currency ?? null,
            notes: blankToNull(input.notes),
            bankNumber: input.bankNumber ?? null,
            branchNumber: input.branchNumber ?? null,
            accountNumber: input.accountNumber ?? null,
          },
          client,
        );
        return inserted.business_id;
      });
      return requireWorker(injector, workerId);
    },
    updateWorker: async (_, { id, input }, { injector }) => {
      const { ownerId } = await ownerOnly(injector);
      const stored = await requireWorker(injector, id);
      const updated = await injector.get(PayrollWorkersProvider).updateWorker({
        workerId: id,
        ownerId,
        employmentType: input.employmentType ?? null,
        firstName: blankToNull(input.firstName),
        lastName: blankToNull(input.lastName),
        nationalId: checkedNationalId(
          input.nationalId,
          input.employmentType ?? stored.employment_type,
          stored.national_id,
        ),
        birthDate: input.birthDate ?? null,
        gender: blankToNull(input.gender),
        email: blankToNull(input.email),
        phone: blankToNull(input.phone),
        address: blankToNull(input.address),
        healthFund: input.healthFund ?? null,
        israelResident: input.israelResident ?? null,
        controllingShareholder: input.controllingShareholder ?? null,
        rndEmployee: input.rndEmployee ?? null,
        startDate: input.startDate ?? null,
        endDate: input.endDate ?? null,
        provider: input.provider ?? null,
        deelContractId: blankToNull(input.deelContractId),
        currency: input.currency ?? null,
        notes: blankToNull(input.notes),
        bankNumber: input.bankNumber ?? null,
        branchNumber: input.branchNumber ?? null,
        accountNumber: input.accountNumber ?? null,
      });
      if (!updated) {
        throw new GraphQLError(`Worker ${id} not found`, { extensions: { code: 'NOT_FOUND' } });
      }
      return requireWorker(injector, id);
    },
    addEmployeeTerms: async (_, { workerId, input }, { injector }) => {
      const { ownerId, caller } = await ownerOnly(injector);
      await requireWorker(injector, workerId);
      const effectiveFrom = parseYearMonth(input.effectiveFrom, 'effectiveFrom');
      assertRate(input.jobPercentage, 'jobPercentage');
      if (input.baseSalary < 0 || (input.globalOvertimeAmount ?? 0) < 0) {
        throw new GraphQLError('Amounts cannot be negative', {
          extensions: { code: 'BAD_USER_INPUT' },
        });
      }
      return injector.get(EmployeeFactsProvider).upsertTerms({
        ownerId,
        workerId,
        effectiveFrom,
        payBasis: input.payBasis ?? 'MONTHLY',
        baseSalary: input.baseSalary,
        currency: input.currency ?? null,
        jobPercentage: input.jobPercentage ?? 100,
        workDaysPerWeek: input.workDaysPerWeek ?? 5,
        globalOvertimeAmount: input.globalOvertimeAmount ?? null,
        globalOvertimePensionable: input.globalOvertimePensionable ?? false,
        allowances: JSON.stringify(
          (input.allowances ?? []).map(item => ({
            code: item.code,
            label: item.label ?? null,
            amount: item.amount,
            pensionable: item.pensionable ?? false,
            taxable: item.taxable ?? true,
          })),
        ),
        benefits: JSON.stringify(
          (input.benefits ?? []).map(item => ({
            code: item.code,
            label: item.label ?? null,
            value: item.value,
          })),
        ),
        notes: blankToNull(input.notes),
        keepNotes: input.notes === undefined,
        createdBy: caller.userId,
      });
    },
    addEmployeeFundAccount: async (_, { workerId, input }, { injector }) => {
      const { ownerId, caller } = await ownerOnly(injector);
      await requireWorker(injector, workerId);
      const effectiveFrom = parseYearMonth(input.effectiveFrom, 'effectiveFrom');
      const active = input.active ?? true;
      if (active && !input.fundId) {
        throw new GraphQLError('fundId is required for an active fund account', {
          extensions: { code: 'BAD_USER_INPUT' },
        });
      }
      for (const [name, value] of Object.entries({
        employeeRate: input.employeeRate,
        employerRate: input.employerRate,
        severanceRate: input.severanceRate,
        disabilityRate: input.disabilityRate,
        section14Coverage: input.section14Coverage,
      })) {
        assertRate(value, name);
      }
      const section14 = input.section14 ?? false;
      if (input.section14From && !section14) {
        throw new GraphQLError('section14From needs section14 to be true', {
          extensions: { code: 'BAD_USER_INPUT' },
        });
      }
      return injector.get(EmployeeFactsProvider).upsertFundAccount({
        ownerId,
        workerId,
        fundKind: input.kind,
        fundId: input.fundId ?? null,
        effectiveFrom,
        active,
        policyNumber: blankToNull(input.policyNumber),
        memberId: blankToNull(input.memberId),
        fundStartDate: input.fundStartDate ?? null,
        employeeRate: input.employeeRate,
        employerRate: input.employerRate,
        severanceRate: input.kind === 'PENSION' ? (input.severanceRate ?? 0) : 0,
        disabilityRate: input.disabilityRate ?? 0,
        section14,
        section14From: input.section14From ?? null,
        section14Coverage: input.section14Coverage ?? null,
        salaryCap: input.salaryCap ?? null,
        notes: blankToNull(input.notes),
        keepNotes: input.notes === undefined,
        createdBy: caller.userId,
      });
    },
    addEmployeeTaxProfile: async (_, { workerId, input }, { injector }) => {
      const { ownerId, caller } = await ownerOnly(injector);
      await requireWorker(injector, workerId);
      const effectiveFrom = parseYearMonth(
        input.effectiveFrom ?? `${input.taxYear}-01`,
        'effectiveFrom',
      );
      if (!effectiveFrom.startsWith(`${input.taxYear}-`)) {
        throw new GraphQLError('effectiveFrom must be a month of taxYear', {
          extensions: { code: 'BAD_USER_INPUT' },
        });
      }
      assertRate(input.childMaintenancePercent, 'childMaintenancePercent');
      const reserveDays = input.combatReserveDaysPreviousYear ?? null;
      if (reserveDays != null && (reserveDays < 0 || reserveDays > 366)) {
        throw new GraphQLError('combatReserveDaysPreviousYear must be between 0 and 366 days', {
          extensions: { code: 'BAD_USER_INPUT' },
        });
      }
      const facts = injector.get(EmployeeFactsProvider);
      const versions = await facts.taxProfilesByWorkerLoader(ownerId).load(workerId);
      const replaced = versions.find(version => version.effective_from === effectiveFrom);
      return facts.upsertTaxProfile({
        ownerId,
        workerId,
        taxYear: input.taxYear,
        effectiveFrom,
        maritalStatus: input.maritalStatus ?? null,
        spouseHasIncome: input.spouseHasIncome ?? null,
        singleParent: input.singleParent ?? false,
        soleParent: input.soleParent ?? false,
        childMaintenancePercent: input.childMaintenancePercent ?? null,
        combatReserveDaysPreviousYear: reserveDays,
        children: JSON.stringify(
          (input.children ?? []).map(child => ({
            birthDate: child.birthDate,
            inCustody: child.inCustody,
            receivesChildAllowance: child.receivesChildAllowance,
            disabled: child.disabled ?? false,
          })),
        ),
        disabled: input.disabled ?? false,
        newImmigrantSince: input.newImmigrantSince ?? null,
        returningResidentSince: input.returningResidentSince ?? null,
        dischargedSoldierRelease: input.dischargedSoldierRelease ?? null,
        militaryServiceMonths: input.militaryServiceMonths ?? null,
        degrees: JSON.stringify(
          (input.degrees ?? []).map(degree => ({
            kind: degree.kind,
            completedOn: degree.completedOn,
          })),
        ),
        eligibleTown: blankToNull(input.eligibleTown),
        eligibleTownSince: input.eligibleTownSince ?? null,
        paysAlimony: input.paysAlimony ?? false,
        mainEmployer: input.mainEmployer ?? true,
        hasOtherIncome: input.hasOtherIncome ?? false,
        otherIncomeKind: input.otherIncomeKind ?? null,
        coordinationCertificates: JSON.stringify(
          (input.coordinationCertificates ?? []).map(certificate => ({
            reference: certificate.reference ?? null,
            validFrom: certificate.validFrom,
            validTo: certificate.validTo,
            taxRate: certificate.taxRate ?? null,
            creditPointsHere: certificate.creditPointsHere ?? null,
            ceilingAmount: certificate.ceilingAmount ?? null,
            notes:
              certificate.notes === undefined
                ? storedCertificateNotes(certificate, replaced)
                : certificate.notes,
          })),
        ),
        authorityCreditPoints: input.authorityCreditPoints ?? null,
        signedDocumentId: input.signedDocumentId ?? null,
        signedAt: input.signedAt ?? null,
        notes: blankToNull(input.notes),
        keepNotes: input.notes === undefined,
        createdBy: caller.userId,
      });
    },
    recordPayslipConsent: async (_, { workerId, method, consentedAt }, { injector }) => {
      const { ownerId } = await ownerOnly(injector);
      await requireWorker(injector, workerId);
      await injector
        .get(PayrollWorkersProvider)
        .setPayslipConsent(
          ownerId,
          workerId,
          method ? { method, consentedAt: consentedAt ?? new Date() } : null,
        );
      return requireWorker(injector, workerId);
    },
    inviteEmployee: async (_, { workerId, email }, { injector }) => {
      const { ownerId } = await ownerOnly(injector);
      await requireUnlinkedWorker(injector, workerId);
      const invitation = await createInvitationForCurrentBusiness(injector, email, 'employee');
      await injector
        .get(PayrollWorkersProvider)
        .setWorkerInvitation(ownerId, workerId, String(invitation.id));
      return { worker: await requireWorker(injector, workerId), invitation };
    },
    setUpWorkerSelfService: async (_, { workerId, email, inviteRemovedMember }, { injector }) => {
      const { ownerId } = await ownerOnly(injector);
      await requireUnlinkedWorker(injector, workerId);
      const workers = injector.get(PayrollWorkersProvider);
      // Someone who already signs in to this business (the owner adding themself as a worker,
      // say) cannot accept an invitation to it: link their login now instead.
      const memberUserId = await injector
        .get(BusinessUsersProvider)
        .getMemberIdByEmail(ownerId, email.trim().toLowerCase());
      if (memberUserId) {
        const linked = await workers.getWorkerByUserId(ownerId, memberUserId);
        if (linked) {
          throw new GraphQLError(
            `This login is already linked to the worker ${workerName(linked)}`,
            { extensions: { code: 'WORKER_LOGIN_TAKEN' } },
          );
        }
        await workers.linkWorkerToUser(ownerId, workerId, memberUserId);
        return { worker: await requireWorker(injector, workerId), invitation: null };
      }
      const invitation = await createInvitationForCurrentBusiness(
        injector,
        email,
        'employee',
        inviteRemovedMember,
      );
      await workers.setWorkerInvitation(ownerId, workerId, String(invitation.id));
      return { worker: await requireWorker(injector, workerId), invitation };
    },
  },
  Worker: {
    id: worker => worker.business_id,
    name: worker => workerName(worker),
    firstName: worker => worker.first_name,
    lastName: worker => worker.last_name,
    employmentType: worker => worker.employment_type as never,
    nationalId: worker => worker.national_id,
    birthDate: worker => worker.birth_date as never,
    gender: worker => worker.gender,
    email: worker => worker.email,
    phone: worker => worker.phone_number,
    address: worker => worker.address,
    healthFund: worker => healthFundOf(worker.kupat_holim) ?? null,
    israelResident: worker => worker.israel_resident,
    controllingShareholder: worker => worker.controlling_shareholder,
    rndEmployee: worker => worker.rnd_employee,
    startDate: worker => worker.start_work_date,
    endDate: worker => worker.end_work_date,
    active: worker => {
      const today = new Date().toISOString().slice(0, 10);
      return (
        worker.start_work_date <= today && (!worker.end_work_date || worker.end_work_date >= today)
      );
    },
    provider: worker => worker.provider as never,
    deelContractId: worker => worker.deel_contract_id,
    currency: worker => worker.currency as never,
    notes: async (worker, _, { injector }) => {
      // the owner's notes about a worker are not shown to the worker
      const caller = await injector.get(PayrollAccessProvider).getCaller();
      return canReadPayroll(caller) ? worker.notes : null;
    },
    bankAccount: worker =>
      worker.bank_number || worker.branch_number || worker.account_number
        ? {
            bankNumber: worker.bank_number,
            branchNumber: worker.branch_number,
            accountNumber: worker.account_number,
          }
        : null,
    hasLogin: worker => !!worker.user_id,
    invitationPending: worker => !worker.user_id && !!worker.invitation_id,
    payslipConsent: worker =>
      worker.payslip_consent_at && worker.payslip_consent_method
        ? {
            consentedAt: worker.payslip_consent_at,
            method: worker.payslip_consent_method as never,
          }
        : null,
    terms: async (worker, { month }, { injector }) => {
      const ownerId = await readable(injector, worker);
      const versions = await injector
        .get(EmployeeFactsProvider)
        .termsByWorkerLoader(ownerId)
        .load(worker.business_id);
      const target = optionalMonth(month);
      // versions come newest first
      return versions.find(version => version.effective_from <= target) ?? null;
    },
    termsHistory: async (worker, _, { injector }) => {
      const ownerId = await readable(injector, worker);
      return injector
        .get(EmployeeFactsProvider)
        .termsByWorkerLoader(ownerId)
        .load(worker.business_id);
    },
    fundAccounts: async (worker, { month }, { injector }) => {
      const ownerId = await readable(injector, worker);
      const versions = await injector
        .get(EmployeeFactsProvider)
        .fundAccountsByWorkerLoader(ownerId)
        .load(worker.business_id);
      const target = optionalMonth(month);
      return (['PENSION', 'TRAINING_FUND'] as const).flatMap(kind => {
        const version = fundAccountInMonth(versions, kind, target);
        return version?.active ? [version] : [];
      });
    },
    fundAccountsHistory: async (worker, _, { injector }) => {
      const ownerId = await readable(injector, worker);
      return injector
        .get(EmployeeFactsProvider)
        .fundAccountsByWorkerLoader(ownerId)
        .load(worker.business_id);
    },
    taxProfile: async (worker, { month }, { injector }) => {
      const ownerId = await readable(injector, worker);
      const versions = await injector
        .get(EmployeeFactsProvider)
        .taxProfilesByWorkerLoader(ownerId)
        .load(worker.business_id);
      return taxProfileInMonth(versions, optionalMonth(month));
    },
    taxProfiles: async (worker, _, { injector }) => {
      const ownerId = await readable(injector, worker);
      return injector
        .get(EmployeeFactsProvider)
        .taxProfilesByWorkerLoader(ownerId)
        .load(worker.business_id);
    },
    monthInputs: async (worker, { fromMonth, toMonth }, { injector }) => {
      const ownerId = await readable(injector, worker);
      const from = fromMonth ? parseYearMonth(fromMonth, 'fromMonth') : null;
      const to = toMonth ? parseYearMonth(toMonth, 'toMonth') : null;
      const rows = await injector
        .get(MonthInputsProvider)
        .inputsByWorkerLoader(ownerId)
        .load(worker.business_id);
      return rows.filter(row => (!from || row.month >= from) && (!to || row.month <= to));
    },
    payslips: async (worker, { year }, { injector }) => {
      const ownerId = await readable(injector, worker);
      const rows = await injector
        .get(PayrollRunsProvider)
        .finalizedPayslipsByWorkerLoader(ownerId)
        .load(worker.business_id);
      return rows
        .filter(row => !year || row.month.startsWith(`${year}-`))
        .map(row => ({ id: row.id, runId: row.run_id, result: payslipOfRow(row) }));
    },
  },
  EmployeeTerms: {
    effectiveFrom: row => row.effective_from,
    payBasis: row => row.pay_basis as never,
    baseSalary: row => Number(row.base_salary),
    currency: row => row.currency as never,
    jobPercentage: row => Number(row.job_percentage),
    workDaysPerWeek: row => row.work_days_per_week,
    globalOvertimeAmount: row => numberOrNull(row.global_overtime_amount),
    globalOvertimePensionable: row => row.global_overtime_pensionable,
    allowances: row => jsonArray(row.allowances),
    benefits: row => jsonArray(row.benefits),
    createdAt: row => row.created_at,
  },
  EmployeeFundAccount: {
    kind: row => row.fund_kind as never,
    fundId: row => row.fund_id,
    fundName: row => row.fund_name,
    effectiveFrom: row => row.effective_from,
    policyNumber: row => row.policy_number,
    memberId: row => row.member_id,
    fundStartDate: row => row.fund_start_date,
    employeeRate: row => Number(row.employee_rate),
    employerRate: row => Number(row.employer_rate),
    severanceRate: row => Number(row.severance_rate),
    disabilityRate: row => Number(row.disability_rate),
    section14: row => row.section_14,
    section14From: row => row.section_14_from,
    section14Coverage: row => numberOrNull(row.section_14_coverage),
    salaryCap: row => numberOrNull(row.salary_cap),
  },
  EmployeeTaxProfile: {
    taxYear: row => row.tax_year,
    effectiveFrom: row => row.effective_from,
    maritalStatus: row => row.marital_status as never,
    spouseHasIncome: row => row.spouse_has_income,
    singleParent: row => row.single_parent,
    soleParent: row => row.sole_parent,
    childMaintenancePercent: row => numberOrNull(row.child_maintenance_percent),
    combatReserveDaysPreviousYear: row => row.combat_reserve_days_previous_year,
    children: row => jsonArray(row.children),
    newImmigrantSince: row => row.new_immigrant_since,
    returningResidentSince: row => row.returning_resident_since,
    dischargedSoldierRelease: row => row.discharged_soldier_release,
    militaryServiceMonths: row => row.military_service_months,
    degrees: row => jsonArray(row.degrees),
    eligibleTown: row => row.eligible_town,
    eligibleTownSince: row => row.eligible_town_since,
    paysAlimony: row => row.pays_alimony,
    mainEmployer: row => row.main_employer,
    hasOtherIncome: row => row.has_other_income,
    otherIncomeKind: row => row.other_income_kind as never,
    coordinationCertificates: row => jsonArray(row.coordination_certificates),
    authorityCreditPoints: row => numberOrNull(row.authority_credit_points),
    signedDocumentId: row => row.signed_document_id,
    signedAt: row => row.signed_at,
  },
  PensionOverview: {
    id: overview => `pension-overview:${overview.ownerId}:${overview.year}`,
  },
  PensionOverviewWorker: {
    worker: (overview, _, { injector }) => requireWorker(injector, overview.workerId),
  },
};
