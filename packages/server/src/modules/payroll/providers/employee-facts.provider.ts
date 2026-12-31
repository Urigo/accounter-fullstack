import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import { filterByKeys } from '../../../shared/helpers/batch-results.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import type {
  IGetFundAccountsByWorkerIdsQuery,
  IGetFundAccountsByWorkerIdsResult,
  IGetTaxProfilesByWorkerIdsQuery,
  IGetTaxProfilesByWorkerIdsResult,
  IGetTermsByWorkerIdsQuery,
  IGetTermsByWorkerIdsResult,
  IUpsertFundAccountParams,
  IUpsertFundAccountQuery,
  IUpsertTaxProfileParams,
  IUpsertTaxProfileQuery,
  IUpsertTermsParams,
  IUpsertTermsQuery,
} from '../types.js';

/**
 * The effective-dated facts of a worker: employment terms, fund accounts and tax profiles. Each
 * write adds a version from a month on; a version for the same month replaces it. With `keepNotes`
 * the replaced version's notes stay: who writes the new one may not be able to read them.
 */

const getTermsByWorkerIds = sql<IGetTermsByWorkerIdsQuery>`
  SELECT *
  FROM accounter_schema.employee_terms
  WHERE employee_id IN $$workerIds
    AND owner_id = $ownerId
  ORDER BY effective_from DESC;`;

const upsertTerms = sql<IUpsertTermsQuery>`
  INSERT INTO accounter_schema.employee_terms (
    owner_id, employee_id, effective_from, pay_basis, base_salary, currency, job_percentage,
    work_days_per_week, global_overtime_amount, global_overtime_pensionable, allowances, benefits,
    notes, created_by
  )
  VALUES (
    $ownerId!, $workerId!, $effectiveFrom!, $payBasis!, $baseSalary!, $currency, $jobPercentage!,
    $workDaysPerWeek!, $globalOvertimeAmount, $globalOvertimePensionable!, $allowances!::jsonb,
    $benefits!::jsonb, $notes, $createdBy
  )
  ON CONFLICT (employee_id, effective_from) DO UPDATE SET
    pay_basis = excluded.pay_basis,
    base_salary = excluded.base_salary,
    currency = excluded.currency,
    job_percentage = excluded.job_percentage,
    work_days_per_week = excluded.work_days_per_week,
    global_overtime_amount = excluded.global_overtime_amount,
    global_overtime_pensionable = excluded.global_overtime_pensionable,
    allowances = excluded.allowances,
    benefits = excluded.benefits,
    notes = CASE WHEN $keepNotes!::boolean THEN employee_terms.notes ELSE excluded.notes END,
    created_by = excluded.created_by
  RETURNING *;`;

const getFundAccountsByWorkerIds = sql<IGetFundAccountsByWorkerIdsQuery>`
  SELECT a.*, f.name AS "fund_name?"
  FROM accounter_schema.employee_fund_accounts a
  LEFT JOIN accounter_schema.pension_funds f ON f.id = a.fund_id
  WHERE a.employee_id IN $$workerIds
    AND a.owner_id = $ownerId
  ORDER BY a.effective_from DESC, a.fund_kind;`;

const upsertFundAccount = sql<IUpsertFundAccountQuery>`
  INSERT INTO accounter_schema.employee_fund_accounts (
    owner_id, employee_id, fund_kind, fund_id, effective_from, active, policy_number, member_id,
    fund_start_date, employee_rate, employer_rate, severance_rate, disability_rate, section_14,
    section_14_from, section_14_coverage, salary_cap, notes, created_by
  )
  VALUES (
    $ownerId!, $workerId!, $fundKind!, $fundId, $effectiveFrom!, $active!, $policyNumber, $memberId,
    $fundStartDate, $employeeRate!, $employerRate!, $severanceRate!, $disabilityRate!, $section14!,
    $section14From, $section14Coverage, $salaryCap, $notes, $createdBy
  )
  ON CONFLICT (employee_id, fund_kind, effective_from) DO UPDATE SET
    fund_id = excluded.fund_id,
    active = excluded.active,
    policy_number = excluded.policy_number,
    member_id = excluded.member_id,
    fund_start_date = excluded.fund_start_date,
    employee_rate = excluded.employee_rate,
    employer_rate = excluded.employer_rate,
    severance_rate = excluded.severance_rate,
    disability_rate = excluded.disability_rate,
    section_14 = excluded.section_14,
    section_14_from = excluded.section_14_from,
    section_14_coverage = excluded.section_14_coverage,
    salary_cap = excluded.salary_cap,
    notes = CASE WHEN $keepNotes!::boolean
      THEN employee_fund_accounts.notes ELSE excluded.notes END,
    created_by = excluded.created_by
  RETURNING id;`;

const getTaxProfilesByWorkerIds = sql<IGetTaxProfilesByWorkerIdsQuery>`
  SELECT *
  FROM accounter_schema.employee_tax_profiles
  WHERE employee_id IN $$workerIds
    AND owner_id = $ownerId
  ORDER BY effective_from DESC;`;

const upsertTaxProfile = sql<IUpsertTaxProfileQuery>`
  INSERT INTO accounter_schema.employee_tax_profiles (
    owner_id, employee_id, tax_year, effective_from, marital_status, spouse_has_income,
    single_parent, sole_parent, child_maintenance_percent, combat_reserve_days_previous_year,
    children, disabled, new_immigrant_since, returning_resident_since,
    discharged_soldier_release, military_service_months, degrees, eligible_town,
    eligible_town_since, pays_alimony, main_employer, has_other_income, other_income_kind,
    coordination_certificates, authority_credit_points, signed_document_id, signed_at, notes,
    created_by
  )
  VALUES (
    $ownerId!, $workerId!, $taxYear!, $effectiveFrom!, $maritalStatus, $spouseHasIncome,
    $singleParent!, $soleParent!, $childMaintenancePercent, $combatReserveDaysPreviousYear,
    $children!::jsonb, $disabled!, $newImmigrantSince, $returningResidentSince,
    $dischargedSoldierRelease, $militaryServiceMonths, $degrees!::jsonb, $eligibleTown,
    $eligibleTownSince, $paysAlimony!, $mainEmployer!, $hasOtherIncome!, $otherIncomeKind,
    $coordinationCertificates!::jsonb, $authorityCreditPoints, $signedDocumentId, $signedAt, $notes,
    $createdBy
  )
  ON CONFLICT (employee_id, effective_from) DO UPDATE SET
    tax_year = excluded.tax_year,
    marital_status = excluded.marital_status,
    spouse_has_income = excluded.spouse_has_income,
    single_parent = excluded.single_parent,
    sole_parent = excluded.sole_parent,
    child_maintenance_percent = excluded.child_maintenance_percent,
    combat_reserve_days_previous_year = excluded.combat_reserve_days_previous_year,
    children = excluded.children,
    disabled = excluded.disabled,
    new_immigrant_since = excluded.new_immigrant_since,
    returning_resident_since = excluded.returning_resident_since,
    discharged_soldier_release = excluded.discharged_soldier_release,
    military_service_months = excluded.military_service_months,
    degrees = excluded.degrees,
    eligible_town = excluded.eligible_town,
    eligible_town_since = excluded.eligible_town_since,
    pays_alimony = excluded.pays_alimony,
    main_employer = excluded.main_employer,
    has_other_income = excluded.has_other_income,
    other_income_kind = excluded.other_income_kind,
    coordination_certificates = excluded.coordination_certificates,
    authority_credit_points = excluded.authority_credit_points,
    signed_document_id = excluded.signed_document_id,
    signed_at = excluded.signed_at,
    notes = CASE WHEN $keepNotes!::boolean
      THEN employee_tax_profiles.notes ELSE excluded.notes END,
    created_by = excluded.created_by
  RETURNING *;`;

export type TermsRow = IGetTermsByWorkerIdsResult;
export type FundAccountRow = IGetFundAccountsByWorkerIdsResult;
export type TaxProfileRow = IGetTaxProfilesByWorkerIdsResult;

@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class EmployeeFactsProvider {
  constructor(private db: TenantAwareDBClient) {}

  private loaders = new Map<string, DataLoader<string, unknown[]>>();

  private loaderFor<T extends { employee_id: string }>(
    kind: string,
    ownerId: string,
    fetch: (workerIds: readonly string[]) => Promise<T[]>,
  ): DataLoader<string, T[]> {
    const key = `${kind}|${ownerId}`;
    let loader = this.loaders.get(key) as DataLoader<string, T[]> | undefined;
    if (!loader) {
      loader = new DataLoader(async (workerIds: readonly string[]) => {
        const rows = await fetch(workerIds);
        return filterByKeys(workerIds, rows, row => row.employee_id);
      });
      this.loaders.set(key, loader as DataLoader<string, unknown[]>);
    }
    return loader;
  }

  /** Terms versions of a worker, newest first. */
  public termsByWorkerLoader(ownerId: string) {
    return this.loaderFor('terms', ownerId, workerIds =>
      getTermsByWorkerIds.run({ workerIds, ownerId }, this.db),
    );
  }

  /** Fund account versions of a worker, newest first. */
  public fundAccountsByWorkerLoader(ownerId: string) {
    return this.loaderFor('funds', ownerId, workerIds =>
      getFundAccountsByWorkerIds.run({ workerIds, ownerId }, this.db),
    );
  }

  /** Tax profile versions of a worker, newest first. */
  public taxProfilesByWorkerLoader(ownerId: string) {
    return this.loaderFor('tax', ownerId, workerIds =>
      getTaxProfilesByWorkerIds.run({ workerIds, ownerId }, this.db),
    );
  }

  public async upsertTerms(params: IUpsertTermsParams) {
    const [row] = await upsertTerms.run(params, this.db);
    this.clearCache();
    return row;
  }

  public async upsertFundAccount(params: IUpsertFundAccountParams) {
    const [row] = await upsertFundAccount.run(params, this.db);
    this.clearCache();
    const versions = await this.fundAccountsByWorkerLoader(params.ownerId!).load(params.workerId!);
    return versions.find(version => version.id === row.id)!;
  }

  public async upsertTaxProfile(params: IUpsertTaxProfileParams) {
    const [row] = await upsertTaxProfile.run(params, this.db);
    this.clearCache();
    return row;
  }

  public clearCache() {
    for (const loader of this.loaders.values()) {
      loader.clearAll();
    }
  }
}
