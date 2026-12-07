import { formatFinancialAmount } from '../../../shared/helpers/index.js';
import { TransferOrdersProvider } from '../providers/transfer-orders.provider.js';
import type { TransactionsModule } from '../types.js';

/** The beneficiary address in one line, from the parts the bank keeps separately. */
function beneficiaryAddress(order: {
  beneficiary_street: string | null;
  beneficiary_building_number: string | null;
  beneficiary_city: string | null;
  beneficiary_zip_code: string | null;
}): string | null {
  const street = [order.beneficiary_street, order.beneficiary_building_number]
    .filter(Boolean)
    .join(' ');
  const city = [order.beneficiary_zip_code, order.beneficiary_city].filter(Boolean).join(' ');
  return [street, city].filter(Boolean).join(', ') || null;
}

const transferOrderField = (
  transactionId: string,
  _: unknown,
  { injector }: GraphQLModules.Context,
) => injector.get(TransferOrdersProvider).getTransferOrderByTransactionIdLoader.load(transactionId);

export const transferOrdersResolvers: TransactionsModule.Resolvers = {
  CommonTransaction: {
    transferOrder: transferOrderField,
  },
  ConversionTransaction: {
    transferOrder: transferOrderField,
  },
  BankTransferOrder: {
    id: order => order.id,
    orderNumber: order => order.order_number,
    status: order => order.status_description ?? order.status_code,
    beneficiaryName: order => order.beneficiary_name,
    reference: order => order.reference,
    amount: order => formatFinancialAmount(order.amount, order.currency),
    debitDate: order => order.debit_date,
    paymentDetails: order => order.payment_details,
    transferPurpose: order => order.transfer_purpose,
    foreignFeeTerms: order => order.foreign_fee_terms,
    beneficiaryAddress: order => beneficiaryAddress(order),
    beneficiaryCountry: order => order.beneficiary_country,
    beneficiaryAccount: order => order.beneficiary_account,
    beneficiaryBankName: order => order.beneficiary_bank_name,
    beneficiaryBankSwift: order => order.beneficiary_bank_swift,
    beneficiaryBankCountry: order => order.beneficiary_bank_country,
  },
};
