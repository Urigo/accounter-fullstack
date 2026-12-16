import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import { filterByKeys, findByKeys } from '../../../shared/helpers/batch-results.js';
import { reassureOwnerIdExists } from '../../../shared/helpers/index.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { AuthContextProvider } from '../../auth/providers/auth-context.provider.js';
import { BusinessesProvider } from '../../financial-entities/providers/businesses.provider.js';
import type {
  IDeleteContractQuery,
  IGetAllOpenContractsQuery,
  IGetAllOpenContractsResult,
  IGetContractsByAdminBusinessIdsQuery,
  IGetContractsByClientIdsQuery,
  IGetContractsByFiltersParams,
  IGetContractsByFiltersQuery,
  IGetContractsByIdsQuery,
  IInsertContractParams,
  IInsertContractQuery,
  IUpdateContractParams,
  IUpdateContractQuery,
} from '../types.js';

const getAllOpenContracts = sql<IGetAllOpenContractsQuery>`
    SELECT *
    FROM accounter_schema.clients_contracts
    WHERE is_active IS TRUE;`;

const getContractsByIds = sql<IGetContractsByIdsQuery>`
    SELECT *
    FROM accounter_schema.clients_contracts
    WHERE id In $$ids;`;

const getContractsByAdminBusinessIds = sql<IGetContractsByAdminBusinessIdsQuery>`
    SELECT *
    FROM accounter_schema.clients_contracts
    WHERE owner_id IN $$adminBusinessIds;`;

const getContractsByClientIds = sql<IGetContractsByClientIdsQuery>`
    SELECT *
    FROM accounter_schema.clients_contracts
    WHERE client_id IN $$clientIds;`;

const getContractsByFilters = sql<IGetContractsByFiltersQuery>`
    SELECT *
    FROM accounter_schema.clients_contracts
    WHERE ($isOwnerIds = 0 OR owner_id IN $$ownerIds)
      AND ($isClientIds = 0 OR client_id IN $$clientIds)
      AND ($isContractIds = 0 OR id IN $$contractIds)
      -- a NULL is_active reads as inactive everywhere else (the resolver
      -- returns is_active ?? false), so fold it in rather than dropping those
      -- rows from an isActive: false search.
      AND ($isActive::BOOLEAN IS NULL OR COALESCE(is_active, FALSE) = $isActive)
    ORDER BY start_date DESC, id;`;

const deleteContract = sql<IDeleteContractQuery>`
    DELETE FROM accounter_schema.clients_contracts
    WHERE id = $id;`;

const updateContract = sql<IUpdateContractQuery>`
      UPDATE accounter_schema.clients_contracts
      SET
      client_id = COALESCE(
        $clientId,
        client_id
      ),
      purchase_orders = COALESCE(
        $purchaseOrders,
        purchase_orders
      ),
      start_date = COALESCE(
        $startDate,
        start_date
      ),
      end_date = COALESCE(
        $endDate,
        end_date
      ),
      remarks = COALESCE(
        $remarks,
        remarks
      ),
      document_type = COALESCE(
        $documentType,
        document_type
      ),
      amount = COALESCE(
        $amount,
        amount
      ),
      currency = COALESCE(
        $currency,
        currency
      ),
      billing_cycle = COALESCE(
        $billingCycle,
        billing_cycle
      ),
      product = COALESCE(
        $product,
        product
      ),
      plan = COALESCE(
        $plan,
        plan
      ),
      is_active = COALESCE(
        $isActive,
        is_active
      ),
      ms_cloud = COALESCE(
        $msCloud,
        ms_cloud
      ),
      operations_count = COALESCE(
        $operationsLimit,
        operations_count
      )
      WHERE
        id = $contractId
      RETURNING *;
    `;

const insertContract = sql<IInsertContractQuery>`
        INSERT INTO accounter_schema.clients_contracts (
          client_id,
          purchase_orders,
          start_date,
          end_date,
          remarks,
          document_type,
          amount,
          currency,
          billing_cycle,
          product,
          plan,
          is_active,
          ms_cloud,
          operations_count,
          owner_id
        )
        VALUES ($clientId,
          $purchaseOrders,
          $startDate,
          $endDate,
          $remarks,
          $documentType,
          $amount,
          $currency,
          $billingCycle,
          $product,
          $plan,
          $isActive,
          $msCloud,
          $operationsLimit,
          $ownerId)
        RETURNING *;`;

/** Caller-facing filters for {@link ContractsProvider.getContractsByFilters}. */
export type ContractsFiltersParams = {
  ownerIds?: readonly string[] | null;
  clientIds?: readonly string[] | null;
  contractIds?: readonly string[] | null;
  isActive?: boolean | null;
};

@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class ContractsProvider {
  private businessIdCache: string | null = null;
  constructor(
    private db: TenantAwareDBClient,
    private businessesProvider: BusinessesProvider,
    private authContextProvider: AuthContextProvider,
  ) {}

  private async getBusinessId() {
    if (this.businessIdCache !== null) {
      return this.businessIdCache;
    }
    const authContext = await this.authContextProvider.getAuthContext();
    this.businessIdCache = authContext?.tenant.businessId ?? null;
    return this.businessIdCache;
  }

  private allOpenContractsCache: Promise<IGetAllOpenContractsResult[]> | null = null;
  public getAllOpenContracts() {
    if (this.allOpenContractsCache) {
      return this.allOpenContractsCache;
    }
    this.allOpenContractsCache = getAllOpenContracts.run(undefined, this.db).then(contracts => {
      if (contracts) {
        contracts.map(contract => {
          this.getContractsByIdLoader.prime(contract.id, contract);
        });
      }
      return contracts;
    });
    return this.allOpenContractsCache;
  }

  private async contractsByIds(ids: readonly string[]) {
    const contracts = await getContractsByIds.run({ ids }, this.db);
    return findByKeys(ids, contracts, contract => contract.id);
  }

  public getContractsByIdLoader = new DataLoader((ids: readonly string[]) =>
    this.contractsByIds(ids),
  );

  private async contractsByAdminBusinessIds(adminBusinessIds: readonly string[]) {
    const contracts = await getContractsByAdminBusinessIds.run({ adminBusinessIds }, this.db);

    contracts.map(contract => {
      this.getContractsByIdLoader.prime(contract.id, contract);
    });

    return filterByKeys(adminBusinessIds, contracts, contract => contract.owner_id);
  }

  public getContractsByAdminBusinessIdLoader = new DataLoader(
    (adminBusinessIds: readonly string[]) => this.contractsByAdminBusinessIds(adminBusinessIds),
  );

  private async contractsByClients(clientIds: readonly string[]) {
    const contracts = await getContractsByClientIds.run({ clientIds }, this.db);
    contracts.map(contract => {
      this.getContractsByIdLoader.prime(contract.id, contract);
    });
    return filterByKeys(clientIds, contracts, contract => contract.client_id);
  }

  public getContractsByClientIdLoader = new DataLoader((ids: readonly string[]) =>
    this.contractsByClients(ids),
  );

  public getContractsByFilters(params: ContractsFiltersParams) {
    const isOwnerIds = !!params.ownerIds?.filter(Boolean).length;
    const isClientIds = !!params.clientIds?.filter(Boolean).length;
    const isContractIds = !!params.contractIds?.filter(Boolean).length;

    const fullParams: IGetContractsByFiltersParams = {
      isOwnerIds: isOwnerIds ? 1 : 0,
      isClientIds: isClientIds ? 1 : 0,
      isContractIds: isContractIds ? 1 : 0,
      // pgtyped requires a non-empty array for `IN $$list`; the matching `is*`
      // flag short-circuits the predicate, so the placeholder is never compared.
      // Spread rather than pass the caller's readonly arrays straight through:
      // the generated params take mutable arrays.
      ownerIds: isOwnerIds ? [...params.ownerIds!] : [null],
      clientIds: isClientIds ? [...params.clientIds!] : [null],
      contractIds: isContractIds ? [...params.contractIds!] : [null],
      isActive: params.isActive ?? null,
    };

    return getContractsByFilters.run(fullParams, this.db).then(contracts => {
      contracts.map(contract => this.getContractsByIdLoader.prime(contract.id, contract));
      return contracts;
    });
  }

  public async createContract(params: IInsertContractParams) {
    const businessId = await this.getBusinessId();
    if (!businessId) {
      throw new Error('Business ID is required for creating a contract');
    }
    const [newContract] = await insertContract.run(
      reassureOwnerIdExists(params, businessId),
      this.db,
    );
    this.getContractsByIdLoader.prime(newContract.id, newContract);

    // Invalidate list caches
    this.getContractsByClientIdLoader.clear(newContract.client_id);
    const business = await this.businessesProvider.getBusinessByIdLoader.load(
      newContract.client_id,
    );
    if (business?.owner_id) {
      this.getContractsByAdminBusinessIdLoader.clear(business.owner_id);
    }

    return newContract;
  }

  public async updateContract(params: IUpdateContractParams) {
    const [updatedContract] = await updateContract.run(params, this.db);
    if (params.contractId) {
      await this.invalidateCacheForContract(params.contractId);
    } else {
      this.clearCache();
    }
    this.getContractsByIdLoader.prime(updatedContract.id, updatedContract);
    return updatedContract;
  }

  public async deleteContract(contractId: string) {
    await deleteContract.run({ id: contractId }, this.db);
    await this.invalidateCacheForContract(contractId);
    return true;
  }

  public async invalidateCacheForContract(contractId: string) {
    const contract = await this.getContractsByIdLoader.load(contractId);
    if (contract) {
      this.getContractsByClientIdLoader.clear(contract.client_id);
      const business = await this.businessesProvider.getBusinessByIdLoader.load(contract.client_id);
      if (business?.owner_id) {
        this.getContractsByAdminBusinessIdLoader.clear(business.owner_id);
      }
    }
    this.allOpenContractsCache = null;
  }

  public clearCache() {
    this.getContractsByAdminBusinessIdLoader.clearAll();
    this.getContractsByClientIdLoader.clearAll();
    this.getContractsByIdLoader.clearAll();
    this.allOpenContractsCache = null;
  }
}
