import { errorSimplifier } from '../../../shared/errors.js';
import { formatFinancialAmount } from '../../../shared/helpers/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { DepreciationProvider } from '../../depreciation/providers/depreciation.provider.js';
import { TransactionsProvider } from '../../transactions/providers/transactions.provider.js';
import {
  calculateTotalAmount,
  getChargeDocumentsMeta,
  getChargeTransactionsMeta,
} from '../helpers/common.helper.js';
import { validateCharge } from '../helpers/validate.helper.js';
import { ChargePriorPeriodProvider } from '../providers/charge-prior-period.provider.js';
import { ChargeSpreadProvider } from '../providers/charge-spread.provider.js';
import { ChargesProvider } from '../providers/charges.provider.js';
import type { ChargesModule } from '../types.js';

export const commonChargeFields: ChargesModule.ChargeResolvers = {
  id: DbCharge => DbCharge.id,
  ownerId: DbCharge => DbCharge.owner_id,
  vat: async (dbCharge, _, { injector }) => {
    try {
      const { documentsVatAmount, documentsCurrency } = await getChargeDocumentsMeta(
        dbCharge,
        injector,
      );
      return documentsVatAmount != null && documentsCurrency
        ? formatFinancialAmount(documentsVatAmount, documentsCurrency)
        : null;
    } catch (error) {
      throw errorSimplifier('Failed to fetch VAT amount', error);
    }
  },
  totalAmount: async (dbCharge, _, { injector }) => {
    const { defaultLocalCurrency } = await injector
      .get(AdminContextProvider)
      .getVerifiedAdminContext();
    return calculateTotalAmount(dbCharge, injector, defaultLocalCurrency).catch(error => {
      throw errorSimplifier('Failed to fetch total amount', error);
    });
  },
  property: async (dbCharge, _, { injector }) => {
    try {
      const depreciation = await injector
        .get(DepreciationProvider)
        .getDepreciationRecordsByChargeIdLoader.load(dbCharge.id);
      return depreciation.length > 0;
    } catch (error) {
      throw errorSimplifier('Failed to fetch depreciation records', error);
    }
  },
  decreasedVAT: DbCharge => DbCharge.is_property,
  isInvoicePaymentDifferentCurrency: DbCharge => DbCharge.invoice_payment_currency_diff,
  userDescription: DbCharge => DbCharge.user_description,
  minEventDate: async (DbCharge, _, { injector }) =>
    getChargeTransactionsMeta(DbCharge, injector)
      .then(({ transactionsMinEventDate }) => transactionsMinEventDate)
      .catch(error => {
        throw errorSimplifier('Failed to fetch charge transactions meta', error);
      }),
  minDebitDate: async (DbCharge, _, { injector }) =>
    getChargeTransactionsMeta(DbCharge, injector)
      .then(({ transactionsMinDebitDate }) => transactionsMinDebitDate)
      .catch(error => {
        throw errorSimplifier('Failed to fetch min debit date', error);
      }),
  minDocumentsDate: async (DbCharge, _, { injector }) =>
    getChargeDocumentsMeta(DbCharge, injector)
      .then(docsMeta => docsMeta.documentsMinDate)
      .catch(error => {
        throw errorSimplifier('Failed to fetch min documents date', error);
      }),
  maxEventDate: async (DbCharge, _, { injector }) =>
    getChargeTransactionsMeta(DbCharge, injector)
      .then(({ transactionsMaxEventDate }) => transactionsMaxEventDate)
      .catch(error => {
        throw errorSimplifier('Failed to fetch charge transactions meta', error);
      }),
  maxDebitDate: async (DbCharge, _, { injector }) =>
    getChargeTransactionsMeta(DbCharge, injector)
      .then(({ transactionsMaxDebitDate }) => transactionsMaxDebitDate)
      .catch(error => {
        throw errorSimplifier('Failed to fetch max debit date', error);
      }),
  maxDocumentsDate: async (DbCharge, _, { injector }) =>
    getChargeDocumentsMeta(DbCharge, injector)
      .then(docsMeta => docsMeta.documentsMaxDate)
      .catch(error => {
        throw errorSimplifier('Failed to fetch max documents date', error);
      }),
  validationData: (DbCharge, _, { injector }) =>
    validateCharge(DbCharge, injector).catch(error => {
      throw errorSimplifier('Failed to fetch validation data', error);
    }),
  metadata: DbCharge => DbCharge,
  yearsOfRelevance: async (DbCharge, _, { injector }) => {
    try {
      const spreadRecords = await injector
        .get(ChargeSpreadProvider)
        .getChargeSpreadByChargeIdLoader.load(DbCharge.id);
      return (
        spreadRecords?.map(record => ({
          year: record.year_of_relevance,
          amount: record.amount ? Number(record.amount) : null,
        })) ?? null
      );
    } catch (error) {
      throw errorSimplifier('Failed to fetch charge spread records', error);
    }
  },
  priorPeriodYear: (DbCharge, _, { injector }) =>
    injector
      .get(ChargePriorPeriodProvider)
      .getYearByChargeIdLoader.load(DbCharge.id)
      .catch(error => {
        throw errorSimplifier('Failed to fetch the prior period of the charge', error);
      }),
  optionalVAT: DbCharge => DbCharge.optional_vat,
  optionalDocuments: DbCharge => DbCharge.documents_optional_flag,
};

export const commonDocumentsFields: ChargesModule.DocumentResolvers = {
  charge: async (documentRoot, _, { injector }) => {
    if (!documentRoot.charge_id) {
      return null;
    }
    try {
      const charge = await injector
        .get(ChargesProvider)
        .getChargeByIdLoader.load(documentRoot.charge_id);
      return charge ?? null;
    } catch (error) {
      throw errorSimplifier('Failed to fetch charge for document', error);
    }
  },
};

export const commonTransactionFields:
  ChargesModule.CommonTransactionResolvers | ChargesModule.ConversionTransactionResolvers = {
  charge: async (transactionId, _, { injector }) => {
    try {
      const transaction = await injector
        .get(TransactionsProvider)
        .transactionByIdLoader.load(transactionId);
      if (transaction instanceof Error) {
        throw transaction;
      }
      const charge = await injector
        .get(ChargesProvider)
        .getChargeByIdLoader.load(transaction.charge_id);
      if (!charge) {
        throw new Error(`Charge ID="${transaction.charge_id}" not found`);
      }
      return charge;
    } catch (error) {
      throw errorSimplifier('Failed to fetch charge for transaction', error);
    }
  },
};
