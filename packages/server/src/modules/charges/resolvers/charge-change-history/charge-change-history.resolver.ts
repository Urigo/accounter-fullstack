import type { ChargeChangedField } from '../../../../__generated__/types.js';
import { sourceOfChange } from '../../helpers/charge-change-history.helper.js';
import { ChargeFieldChangesProvider } from '../../providers/charge-field-changes.provider.js';
import type { ChargesModule } from '../../types.js';

const changeHistory: ChargesModule.ChargeResolvers['changeHistory'] = (DbCharge, _, { injector }) =>
  injector.get(ChargeFieldChangesProvider).getChangesByChargeIdLoader.load(DbCharge.id);

const commonChargeFields: ChargesModule.ChargeResolvers = { changeHistory };

export const chargeChangeHistoryResolvers: ChargesModule.Resolvers = {
  Query: {
    chargeChangeHistory: (_, { chargeId }, { injector }) =>
      injector.get(ChargeFieldChangesProvider).getChangesByChargeIdLoader.load(chargeId),
  },
  ChargeFieldChange: {
    id: row => row.id,
    chargeId: row => row.charge_id,
    // The column's CHECK holds the same values as the enum.
    field: row => row.field as ChargeChangedField,
    oldValue: row => row.old_value,
    newValue: row => row.new_value,
    changedAt: row => row.changed_at,
    userId: row => row.user_id,
    source: row => sourceOfChange(row),
    agentClient: row => row.agent_client,
    requestId: row => row.request_id,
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
};
