import { GraphQLError } from 'graphql';
import { noteAffectedCharges } from '../../../plugins/request-log-plugin.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { BusinessTripsTypes } from '../../business-trips/index.js';
import { BusinessTripsProvider } from '../../business-trips/providers/business-trips.provider.js';
import type { ChargesTypes } from '../../charges';
import { ChargesProvider } from '../../charges/providers/charges.provider.js';
import type { IGetChargesByIdsResult } from '../../charges/types.js';
import { AccountantApprovalProvider } from '../providers/accountant-approval.provider.js';
import type { AccountantApprovalModule } from '../types.js';
import { commonChargeFields } from './common.js';

export const MAX_CHARGES_APPROVAL_UPDATES = 500;

export const accountantApprovalResolvers: AccountantApprovalModule.Resolvers = {
  Query: {
    accountantApprovalStatus: async (_, { from, to }, { injector }) => {
      try {
        const { ownerId } = await injector.get(AdminContextProvider).getVerifiedAdminContext();

        const statuses = await injector.get(AccountantApprovalProvider).getChargesApprovalStatus({
          fromDate: from,
          toDate: to,
          ownerIds: [ownerId],
        });
        if (!statuses || statuses.length === 0) {
          throw new GraphQLError('No charges found for the specified date range');
        }
        const status = statuses[0];
        return {
          totalCharges: parseInt(status.total_charges ?? '0', 10),
          approvedCount: parseInt(status.approved_charges ?? '0', 10),
          pendingCount: parseInt(status.pending_charges ?? '0', 10),
          unapprovedCount: parseInt(status.unapproved_charges ?? '0', 10),
        };
      } catch (error) {
        console.error('Error fetching accountant approval status:', error);
        throw new GraphQLError('Failed to fetch accountant approval status');
      }
    },
  },
  Mutation: {
    updateChargeAccountantApproval: async (
      _,
      { chargeId, approvalStatus },
      { injector, requestLog },
    ) => {
      noteAffectedCharges({ requestLog }, [chargeId]);
      const adjustedFields: ChargesTypes.IUpdateAccountantApprovalParams = {
        accountantStatus: approvalStatus,
        chargeId,
      };
      const updatedCharge = await injector
        .get(ChargesProvider)
        .updateAccountantApproval({ ...adjustedFields });

      if (!updatedCharge) {
        throw new Error(`Failed to update charge ID='${chargeId}'`);
      }

      return updatedCharge.accountant_status || 'UNAPPROVED';
    },
    batchUpdateChargesAccountantApproval: async (
      _,
      { chargeIds, approvalStatus },
      { injector, requestLog },
    ) => {
      noteAffectedCharges({ requestLog }, chargeIds);
      try {
        const uniqueIds = Array.from(new Set(chargeIds));
        if (uniqueIds.length === 0) {
          throw new GraphQLError('No charges provided for update');
        }
        if (uniqueIds.length > MAX_CHARGES_APPROVAL_UPDATES) {
          throw new GraphQLError(
            `Too many charges in one update (${uniqueIds.length}); the limit is ${MAX_CHARGES_APPROVAL_UPDATES}`,
          );
        }

        // Refuse the whole list before writing anything if a charge is missing (or not visible
        // to the caller), so one bad id does not leave the rest half-applied.
        const existing = await injector
          .get(ChargesProvider)
          .getChargeByIdLoader.loadMany(uniqueIds);
        const missing = uniqueIds.filter(
          (_id, index) => !existing[index] || existing[index] instanceof Error,
        );
        if (missing.length > 0) {
          throw new GraphQLError(`Charges not found: "${missing.join('", "')}"`);
        }

        // One statement for all charges. Setting the status explicitly does not degrade it.
        const updated = await injector
          .get(ChargesProvider)
          .batchUpdateAccountantApproval({ chargeIds: uniqueIds, accountantStatus: approvalStatus })
          .catch(e => {
            console.error(e);
            throw new GraphQLError('Error updating charges accountant approval');
          });
        const updatedById = new Map<string, IGetChargesByIdsResult>(
          updated.map(charge => [charge.id, charge as IGetChargesByIdsResult]),
        );
        const charges = uniqueIds.map(id => updatedById.get(id));
        if (charges.some(charge => !charge)) {
          throw new GraphQLError('Some updated charges could not be read back');
        }
        return { charges: charges as IGetChargesByIdsResult[] };
      } catch (e) {
        let message = 'Error updating charges accountant approval';
        if (e instanceof GraphQLError) {
          message = e.message;
        } else {
          console.error(e);
        }
        return { __typename: 'CommonError', message };
      }
    },
    updateBusinessTripAccountantApproval: async (
      _,
      { businessTripId, approvalStatus },
      { injector },
    ) => {
      const adjustedFields: BusinessTripsTypes.IUpdateAccountantApprovalParams = {
        accountantStatus: approvalStatus,
        businessTripId,
      };
      const res = await injector
        .get(BusinessTripsProvider)
        .updateAccountantApproval({ ...adjustedFields });

      if (!res || res.length === 0) {
        throw new Error(`Failed to update business trip ID='${businessTripId}'`);
      }

      return res[0].accountant_status || 'UNAPPROVED';
    },
  },
  CommonCharge: commonChargeFields,
  FinancialCharge: commonChargeFields,
  ConversionCharge: commonChargeFields,
  SalaryCharge: commonChargeFields,
  InternalTransferCharge: commonChargeFields,
  DividendCharge: commonChargeFields,
  BusinessTripCharge: commonChargeFields,
  MonthlyVatCharge: commonChargeFields,
  BankDepositCharge: commonChargeFields,
  ForeignSecuritiesCharge: commonChargeFields,
  CreditcardBankCharge: commonChargeFields,
  BusinessTrip: {
    accountantApproval: dbBusinessTrip => dbBusinessTrip.accountant_status ?? 'UNAPPROVED',
  },
};
