import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
// oxlint-disable-next-line no-restricted-imports -- type-only, for the transaction client
import type { PoolClient } from 'pg';
import { sql } from '@pgtyped/runtime';
import { findByKeys } from '../../../shared/helpers/batch-results.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import type {
  IGetWorkerByAcceptedInvitationQuery,
  IGetWorkerByUserIdQuery,
  IGetWorkersByIdsQuery,
  IGetWorkersByIdsResult,
  IGetWorkersByOwnerQuery,
  IInsertWorkerParams,
  IInsertWorkerQuery,
  ILinkWorkerUserQuery,
  ISetPayslipConsentQuery,
  ISetWorkerInvitationQuery,
  IUpdateWorkerParams,
  IUpdateWorkerQuery,
} from '../types.js';

/**
 * Every query here names the owner explicitly on top of RLS: a payroll worker is read only within
 * the business the caller acts for.
 */

const getWorkersByOwner = sql<IGetWorkersByOwnerQuery>`
  SELECT e.*, fe.name AS business_name
  FROM accounter_schema.employees e
  JOIN accounter_schema.financial_entities fe ON fe.id = e.business_id
  WHERE e.owner_id = $ownerId
  ORDER BY coalesce(nullif(trim(concat_ws(' ', e.first_name, e.last_name)), ''), fe.name);`;

const getWorkersByIds = sql<IGetWorkersByIdsQuery>`
  SELECT e.*, fe.name AS business_name
  FROM accounter_schema.employees e
  JOIN accounter_schema.financial_entities fe ON fe.id = e.business_id
  WHERE e.business_id IN $$workerIds
    AND e.owner_id = $ownerId;`;

const getWorkerByUserId = sql<IGetWorkerByUserIdQuery>`
  SELECT e.*, fe.name AS business_name
  FROM accounter_schema.employees e
  JOIN accounter_schema.financial_entities fe ON fe.id = e.business_id
  WHERE e.owner_id = $ownerId!
    AND e.user_id = $userId!;`;

const getWorkerByAcceptedInvitation = sql<IGetWorkerByAcceptedInvitationQuery>`
  SELECT e.business_id
  FROM accounter_schema.employees e
  JOIN accounter_schema.invitations i ON i.id = e.invitation_id
  WHERE e.owner_id = $ownerId!
    AND e.user_id IS NULL
    AND i.business_id = $ownerId!
    AND i.user_id = $userId!
    AND i.accepted_at IS NOT NULL
  LIMIT 1;`;

const linkWorkerUser = sql<ILinkWorkerUserQuery>`
  UPDATE accounter_schema.employees
  SET user_id = $userId!
  WHERE business_id = $workerId!
    AND owner_id = $ownerId!
    AND user_id IS NULL
  RETURNING business_id;`;

const setWorkerInvitation = sql<ISetWorkerInvitationQuery>`
  UPDATE accounter_schema.employees
  SET invitation_id = $invitationId!
  WHERE business_id = $workerId!
    AND owner_id = $ownerId!
  RETURNING business_id;`;

const setPayslipConsent = sql<ISetPayslipConsentQuery>`
  UPDATE accounter_schema.employees
  SET payslip_consent_at = $consentedAt,
      payslip_consent_method = $method
  WHERE business_id = $workerId!
    AND owner_id = $ownerId!
  RETURNING business_id;`;

const insertWorker = sql<IInsertWorkerQuery>`
  INSERT INTO accounter_schema.employees (
    business_id, owner_id, employer, employment_type, first_name, last_name, national_id,
    birth_date, gender, email, phone_number, address, israel_resident, controlling_shareholder,
    start_work_date, end_work_date, provider, deel_contract_id, currency, notes, bank_number,
    branch_number, account_number
  )
  VALUES (
    $businessId!, $ownerId!, $ownerId!, $employmentType!, $firstName, $lastName, $nationalId,
    $birthDate, $gender, $email, $phone, $address, $israelResident, $controllingShareholder!,
    $startDate!, $endDate, $provider!, $deelContractId, $currency, $notes, $bankNumber,
    $branchNumber, $accountNumber
  )
  RETURNING business_id;`;

const updateWorker = sql<IUpdateWorkerQuery>`
  UPDATE accounter_schema.employees
  SET
    employment_type = coalesce($employmentType, employment_type),
    first_name = coalesce($firstName, first_name),
    last_name = coalesce($lastName, last_name),
    national_id = coalesce($nationalId, national_id),
    birth_date = coalesce($birthDate, birth_date),
    gender = coalesce($gender, gender),
    email = coalesce($email, email),
    phone_number = coalesce($phone, phone_number),
    address = coalesce($address, address),
    kupat_holim = coalesce($healthFund, kupat_holim),
    israel_resident = coalesce($israelResident, israel_resident),
    controlling_shareholder = coalesce($controllingShareholder, controlling_shareholder),
    rnd_employee = coalesce($rndEmployee, rnd_employee),
    start_work_date = coalesce($startDate, start_work_date),
    end_work_date = coalesce($endDate, end_work_date),
    provider = coalesce($provider, provider),
    deel_contract_id = coalesce($deelContractId, deel_contract_id),
    currency = coalesce($currency, currency),
    notes = coalesce($notes, notes),
    bank_number = coalesce($bankNumber, bank_number),
    branch_number = coalesce($branchNumber, branch_number),
    account_number = coalesce($accountNumber, account_number)
  WHERE business_id = $workerId!
    AND owner_id = $ownerId!
  RETURNING business_id;`;

export type WorkerRow = IGetWorkersByIdsResult;

@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class PayrollWorkersProvider {
  constructor(private db: TenantAwareDBClient) {}

  public getWorkersByOwner(ownerId: string) {
    return getWorkersByOwner.run({ ownerId }, this.db);
  }

  private ownerScopedLoaders = new Map<string, DataLoader<string, WorkerRow | undefined>>();

  /** Workers by id, within one owner. */
  public workerByIdLoader(ownerId: string) {
    let loader = this.ownerScopedLoaders.get(ownerId);
    if (!loader) {
      loader = new DataLoader(async (workerIds: readonly string[]) => {
        const rows = await getWorkersByIds.run({ workerIds, ownerId }, this.db);
        return findByKeys(workerIds, rows, row => row.business_id);
      });
      this.ownerScopedLoaders.set(ownerId, loader);
    }
    return loader;
  }

  public async getWorkerByUserId(ownerId: string, userId: string): Promise<WorkerRow | null> {
    const [row] = await getWorkerByUserId.run({ ownerId, userId }, this.db);
    return row ?? null;
  }

  /**
   * The worker whose invitation `userId` accepted, when the worker is not linked to a login yet, as
   * it is once it is linked. Accepting an invitation runs outside any tenant, so the link itself
   * (`linkWorkerToUser`) is left to the first time the new login uses payroll.
   */
  public async getWorkerByAcceptedInvitation(
    ownerId: string,
    userId: string,
  ): Promise<WorkerRow | null> {
    const [match] = await getWorkerByAcceptedInvitation.run({ ownerId, userId }, this.db);
    const worker = match && (await this.workerByIdLoader(ownerId).load(match.business_id));
    return worker ? { ...worker, user_id: userId } : null;
  }

  /** Links a worker to the login of an existing member of the business. */
  public async linkWorkerToUser(ownerId: string, workerId: string, userId: string) {
    await linkWorkerUser.run({ ownerId, userId, workerId }, this.db);
    this.clearCache();
  }

  public async setWorkerInvitation(ownerId: string, workerId: string, invitationId: string) {
    await setWorkerInvitation.run({ ownerId, workerId, invitationId }, this.db);
    this.clearCache();
  }

  public async setPayslipConsent(
    ownerId: string,
    workerId: string,
    consent: { consentedAt: Date; method: string } | null,
  ) {
    await setPayslipConsent.run(
      {
        ownerId,
        workerId,
        consentedAt: consent?.consentedAt ?? null,
        method: consent?.method ?? null,
      },
      this.db,
    );
    this.clearCache();
  }

  public async insertWorker(params: IInsertWorkerParams, client?: PoolClient) {
    const [row] = await insertWorker.run(params, client ?? this.db);
    this.clearCache();
    return row;
  }

  public async updateWorker(params: IUpdateWorkerParams) {
    const [row] = await updateWorker.run(params, this.db);
    this.clearCache();
    return row ?? null;
  }

  public clearCache() {
    for (const loader of this.ownerScopedLoaders.values()) {
      loader.clearAll();
    }
  }
}
