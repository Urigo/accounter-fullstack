import { GraphQLError } from 'graphql';
import { formatFinancialAmount, type OptionalOwnerId } from '../../../shared/helpers/index.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { normalizeDocumentType } from '../../documents/resolvers/common.js';
import { ClientsProvider } from '../../financial-entities/providers/clients.provider.js';
import {
  contractAnnualValue,
  contractIssueBlocker,
  normalizeBillingCycle,
  normalizeProduct,
  normalizeSubscriptionPlan,
} from '../helpers/contracts.helper.js';
import { ContractsProvider } from '../providers/contracts.provider.js';
import type { ContractsModule, IInsertContractParams, IUpdateContractParams } from '../types.js';

export const contractsResolvers: ContractsModule.Resolvers = {
  Query: {
    allOpenContracts: async (_, __, { injector }) => {
      try {
        return injector.get(ContractsProvider).getAllOpenContracts();
      } catch (e) {
        console.error('Error fetching countries', e);
        throw new GraphQLError('Error fetching countries');
      }
    },
    contractsByClient: async (_, { clientId }, { injector }) => {
      try {
        return injector.get(ContractsProvider).getContractsByClientIdLoader.load(clientId);
      } catch (e) {
        const message = 'Error fetching contracts by client';
        console.error(message, e);
        throw new GraphQLError(message);
      }
    },
    contractsByAdmin: async (_, { adminId }, { injector }) => {
      try {
        return injector.get(ContractsProvider).getContractsByAdminBusinessIdLoader.load(adminId);
      } catch (e) {
        const message = 'Error fetching contracts by admin';
        console.error(message, e);
        throw new GraphQLError(message);
      }
    },
    contractsById: async (_, { id }, { injector }) => {
      try {
        return injector
          .get(ContractsProvider)
          .getContractsByIdLoader.load(id)
          .then(res => {
            if (!res) throw new GraphQLError('Contract not found');
            return res;
          });
      } catch (e) {
        const message = 'Error fetching contracts by id';
        console.error(message, e);
        throw new GraphQLError(message);
      }
    },
    contractsByFilters: async (_, { filters }, { injector }) => {
      try {
        // Awaited inside the `try` on purpose: returning the promise would let a
        // rejection escape the catch below and surface unwrapped.
        return await injector.get(ContractsProvider).getContractsByFilters({
          ownerIds: filters?.ownerIds,
          clientIds: filters?.clientIds,
          contractIds: filters?.contractIds,
          isActive: filters?.isActive,
        });
      } catch (e) {
        const message = 'Error fetching contracts by filters';
        console.error(message, e);
        throw new GraphQLError(message);
      }
    },
  },
  Mutation: {
    createContract: async (_, { input }, { injector }) => {
      try {
        const params: OptionalOwnerId<IInsertContractParams> = {
          amount: input.amount.raw,
          billingCycle: input.billingCycle,
          clientId: input.clientId,
          currency: input.amount.currency,
          documentType: input.documentType,
          endDate: input.endDate,
          isActive: input.isActive,
          msCloud: input.msCloud?.toString(),
          plan: input.plan,
          product: input.product,
          purchaseOrders: [...input.purchaseOrders],
          remarks: input.remarks,
          startDate: input.startDate,
          // The column is NOT NULL, and a NULL parameter bypasses its default of 0
          operationsLimit: (input.operationsLimit ?? 0).toString(),
        };
        const contractsProvider = injector.get(ContractsProvider);
        // Together or not at all: a failed insert must not leave the old contracts deactivated.
        return await injector.get(TenantAwareDBClient).transaction(async () => {
          for (const contractId of input.deactivateContracts ?? []) {
            await contractsProvider.updateContract({ contractId, isActive: false });
          }
          return contractsProvider.createContract(params);
        });
      } catch (e) {
        console.error('Error creating contract', e);
        throw new GraphQLError('Error creating contract');
      }
    },
    updateContract: async (_, { contractId, input }, { injector }) => {
      try {
        const params: IUpdateContractParams = {
          contractId,
          amount: input.amount?.raw,
          billingCycle: input.billingCycle,
          clientId: input.clientId,
          currency: input.amount?.currency,
          documentType: input.documentType,
          endDate: input.endDate,
          isActive: input.isActive,
          msCloud: input.msCloud?.toString(),
          plan: input.plan,
          product: input.product,
          purchaseOrders: input.purchaseOrders ? [...input.purchaseOrders] : undefined,
          remarks: input.remarks,
          startDate: input.startDate,
          operationsLimit: input.operationsLimit?.toString(),
          clearRemarks: input.clearFields?.includes('REMARKS') ?? false,
          clearMsCloud: input.clearFields?.includes('MS_CLOUD') ?? false,
        };
        return await injector.get(ContractsProvider).updateContract(params);
      } catch (e) {
        console.error('Error updating contract', e);
        throw new GraphQLError('Error updating contract');
      }
    },
    deleteContract: async (_, { id }, { injector }) => {
      try {
        return await injector.get(ContractsProvider).deleteContract(id);
      } catch (e) {
        console.error('Error deleting contract', e);
        throw new GraphQLError('Error deleting contract');
      }
    },
  },
  Contract: {
    id: dbContract => dbContract.id,
    ownerId: dbContract => {
      // owner_id is NOT NULL in the schema; guard anyway so a row that predates
      // the backfill surfaces as an explicit error instead of a null in a
      // non-nullable field.
      if (!dbContract.owner_id) {
        throw new GraphQLError(`Contract ${dbContract.id} has no owning business`);
      }
      return dbContract.owner_id;
    },
    client: async (dbContract, _, { injector }) => {
      return injector
        .get(ClientsProvider)
        .getClientByIdLoader.load(dbContract.client_id)
        .then(res => {
          if (!res) throw new GraphQLError('Client not found');
          return res;
        })
        .catch(err => {
          console.error('Error fetching client', err);
          throw new GraphQLError('Error fetching client');
        });
    },
    purchaseOrders: dbContract => dbContract.purchase_orders, //String[]
    startDate: dbContract => dbContract.start_date, //TimelessDate!
    endDate: dbContract => dbContract.end_date, //TimelessDate!
    remarks: dbContract => dbContract.remarks, //String
    amount: dbContract => formatFinancialAmount(dbContract.amount, dbContract.currency), //FinancialAmount!
    documentType: dbContract => normalizeDocumentType(dbContract.document_type), //DocumentType!
    billingCycle: dbContract => normalizeBillingCycle(dbContract.billing_cycle), //BillingCycle!
    isActive: dbContract => dbContract.is_active ?? false, //Boolean!
    product: dbContract => normalizeProduct(dbContract.product), //Product!
    plan: dbContract => normalizeSubscriptionPlan(dbContract.plan), //SubscriptionPlan!
    msCloud: dbContract => dbContract.ms_cloud, //URL
    operationsLimit: dbContract => BigInt(dbContract.operations_count), //Int
    annualValue: dbContract =>
      formatFinancialAmount(contractAnnualValue(dbContract), dbContract.currency),
    issueBlocker: async (dbContract, _, { injector }) => {
      const client = await injector
        .get(ClientsProvider)
        .getClientByIdLoader.load(dbContract.client_id);
      return contractIssueBlocker(dbContract, client?.integrations);
    },
  },
};
