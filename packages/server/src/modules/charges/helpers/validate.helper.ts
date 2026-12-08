import { Injector } from 'graphql-modules';
import type { ResolversTypes } from '../../../__generated__/types.js';
import { ChargeTypeEnum, MissingChargeInfo } from '../../../shared/enums.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { isInvoice } from '../../documents/helpers/common.helper.js';
import {
  basicDocumentValidation,
  validateDocumentAllocation,
} from '../../documents/helpers/validate-document.helper.js';
import { DocumentsProvider } from '../../documents/providers/documents.provider.js';
import { BusinessesProvider } from '../../financial-entities/providers/businesses.provider.js';
import { SecurityExecutionChargesProvider } from '../../foreign-securities/providers/security-execution-charges.provider.js';
import { LedgerProvider } from '../../ledger/providers/ledger.provider.js';
import { MiscExpensesProvider } from '../../misc-expenses/providers/misc-expenses.provider.js';
import { ChargeTagsProvider } from '../../tags/providers/charge-tags.provider.js';
import type { IGetChargesByIdsResult } from '../types.js';
import { getChargeType } from './charge-type.js';
import {
  getChargeBusinesses,
  getChargeDocumentsMeta,
  getChargeTaxCategoryId,
  getChargeTransactionsMeta,
  isEnrichedFilteredCharge,
} from './common.helper.js';

/**
 * Request-scoped memoization of charge validation, keyed by the
 * operation-scoped injector. `validateCharge` is run once per charge while the
 * VAT report buckets charges by missing info, then again by the
 * `Charge.validationData` field resolver for the same charges — cache the
 * validation promise so the second pass reuses the first result instead of
 * re-deriving it. Charges are immutable within a single (read) request, so the
 * two callers always see identical input.
 */
const validationCache = new WeakMap<
  Injector,
  Map<string, Promise<ResolversTypes['ValidationData']>>
>();

export const validateCharge = (
  charge: IGetChargesByIdsResult,
  injector: Injector,
): Promise<ResolversTypes['ValidationData']> => {
  let cache = validationCache.get(injector);
  if (!cache) {
    cache = new Map();
    validationCache.set(injector, cache);
  }
  const cached = cache.get(charge.id);
  if (cached) {
    return cached;
  }
  const result = computeChargeValidation(charge, injector);
  cache.set(charge.id, result);
  return result;
};

/** Whether the charge has documents and every one of them totals exactly zero */
async function hasOnlyZeroAmountDocuments(chargeId: string, injector: Injector): Promise<boolean> {
  const documents = await injector
    .get(DocumentsProvider)
    .getDocumentsByChargeIdLoader.load(chargeId);
  return documents.length > 0 && documents.every(document => document.total_amount === 0);
}

/**
 * Whether the charge's misc expenses settle its counterparty: it has a misc expense, and the
 * counterparty nets to zero, in local currency, in the charge's stored ledger. Invoices paid from a
 * prepaid balance (Deel fees paid from credits) are settled this way, with no bank transaction. An
 * unpaid invoice leaves the counterparty open, so such a charge still needs its transaction.
 */
async function isSettledByMiscExpenses(
  chargeId: string,
  counterpartyId: string | null | undefined,
  injector: Injector,
): Promise<boolean> {
  if (!counterpartyId) {
    return false;
  }
  const [miscExpenses, ledgerRecords] = await Promise.all([
    injector.get(MiscExpensesProvider).getExpensesByChargeIdLoader.load(chargeId),
    injector.get(LedgerProvider).getLedgerRecordsByChargesIdLoader.load(chargeId),
  ]);
  if (!miscExpenses.length) {
    return false;
  }

  let touched = false;
  let net = 0;
  for (const record of ledgerRecords) {
    const sides: Array<[string | null, string | null, number]> = [
      [record.debit_entity1, record.debit_local_amount1, 1],
      [record.debit_entity2, record.debit_local_amount2, 1],
      [record.credit_entity1, record.credit_local_amount1, -1],
      [record.credit_entity2, record.credit_local_amount2, -1],
    ];
    for (const [entity, amount, sign] of sides) {
      if (entity === counterpartyId) {
        touched = true;
        net += sign * Number(amount ?? 0);
      }
    }
  }
  return touched && Math.abs(net) < 0.005;
}

const computeChargeValidation = async (
  charge: IGetChargesByIdsResult,
  injector: Injector,
): Promise<ResolversTypes['ValidationData']> => {
  const missingInfo: Array<MissingChargeInfo> = [];

  const [chargeType, { mainBusinessId, spansSeveralSecurities }, taxCategoryId] = await Promise.all(
    [
      getChargeType(charge, injector),
      getChargeBusinesses(charge, injector),
      getChargeTaxCategoryId(charge, injector),
    ],
  );

  const adminContext = await injector.get(AdminContextProvider).getVerifiedAdminContext();

  const isGeneralFees =
    taxCategoryId === adminContext.general.taxCategories.generalFeeTaxCategoryId;

  // A securities charge can book executions with no cash leg (stock distributions), which have no
  // transaction to show. Their counterparty is the distributed security's business (see
  // `getChargeBusinesses`), but that business may not exist yet. Only the requirement to have them
  // is waived: whatever transactions and counterparty such a charge does hold (say, a merged-in
  // commission fee) are still validated.
  const booksSecurityExecutions =
    chargeType === ChargeTypeEnum.ForeignSecurities &&
    (
      await injector
        .get(SecurityExecutionChargesProvider)
        .linkedExecutionIdsByChargeIdLoader.load(charge.id)
    ).length > 0;

  // A securities charge can span several securities (say, a switch selling one fund to buy
  // another). Each trade is booked against its own security, so having no single counterparty is
  // a valid state — as long as every candidate is a traded security. Any other candidate,
  // including the general securities business of an unrecognized trade, stays flagged.
  const isMultiSecurityCharge =
    chargeType === ChargeTypeEnum.ForeignSecurities && spansSeveralSecurities;

  // check for consistent counterparty business
  const businessNotRequired =
    [ChargeTypeEnum.InternalTransfer, ChargeTypeEnum.Salary, ChargeTypeEnum.Financial].includes(
      chargeType,
    ) || isGeneralFees;
  const businessPromise =
    mainBusinessId && !businessNotRequired
      ? injector.get(BusinessesProvider).getBusinessByIdLoader.load(mainBusinessId)
      : Promise.resolve(undefined);

  const [
    business,
    { invalidTransactions, transactionsCount },
    { documentsVatAmount, invoiceCount, receiptCount },
  ] = await Promise.all([
    businessPromise,
    getChargeTransactionsMeta(charge, injector),
    getChargeDocumentsMeta(charge, injector),
  ]);

  const businessIsFine =
    businessNotRequired ||
    !!business ||
    (booksSecurityExecutions && !mainBusinessId) ||
    isMultiSecurityCharge;
  if (!businessIsFine) {
    missingInfo.push(MissingChargeInfo.Counterparty);
  }

  // validate documents
  let shouldHaveDocuments = true;
  switch (chargeType) {
    case ChargeTypeEnum.Salary:
    case ChargeTypeEnum.InternalTransfer:
    case ChargeTypeEnum.Dividend:
    case ChargeTypeEnum.Conversion:
    case ChargeTypeEnum.MonthlyVat:
    case ChargeTypeEnum.CreditcardBankCharge:
    case ChargeTypeEnum.Financial:
    case ChargeTypeEnum.BusinessTrip:
    case ChargeTypeEnum.BankDeposit:
    case ChargeTypeEnum.ForeignSecurities:
      shouldHaveDocuments = false;
  }
  if (isGeneralFees || business?.no_invoices_required === true || charge.documents_optional_flag) {
    shouldHaveDocuments = false;
  }
  let documentsAreFine: boolean;
  if (shouldHaveDocuments) {
    const documents = await injector
      .get(DocumentsProvider)
      .getDocumentsByChargeIdLoader.load(charge.id);
    let missingAllocationNumber = false;
    await Promise.all(
      documents.map(async doc => {
        if (isInvoice(doc.type)) {
          const validAllocation = await validateDocumentAllocation(doc, injector);
          if (!validAllocation) {
            missingAllocationNumber = true;
          }
        }
      }),
    );
    const isReceiptEnough = !!(business?.can_settle_with_receipt && receiptCount > 0);
    // Derived from the loaded documents (not the meta helper) so enriched
    // charge rows keep the exact basicDocumentValidation semantics.
    const dbDocumentsAreValid = !documents.some(doc => !basicDocumentValidation(doc));
    documentsAreFine =
      dbDocumentsAreValid && (invoiceCount > 0 || isReceiptEnough) && !missingAllocationNumber;
  } else {
    documentsAreFine = true;
  }
  if (!documentsAreFine) {
    missingInfo.push(MissingChargeInfo.Documents);
  }

  // validate transactions
  const hasTransaction = transactionsCount >= 1;
  // A charge whose documents all total zero has nothing to pay, so no transaction is expected: Deel,
  // for example, issues $0 invoices for fees it paid in full from prepaid credits. The ledger skips
  // such documents too (`isZeroAmountDocument`). A transaction the charge does hold is still checked.
  const paysNothing = !hasTransaction && (await hasOnlyZeroAmountDocuments(charge.id, injector));
  // A charge settled by its misc expenses (invoices paid from a prepaid balance) has its payment
  // there instead (see `isSettledByMiscExpenses`).
  const settledByMiscExpenses =
    !hasTransaction &&
    !paysNothing &&
    (await isSettledByMiscExpenses(charge.id, mainBusinessId, injector));
  const transactionsNotRequired =
    [ChargeTypeEnum.Financial].includes(chargeType) || paysNothing || settledByMiscExpenses;
  const transactionsAreFine =
    transactionsNotRequired ||
    ((hasTransaction || booksSecurityExecutions) && !invalidTransactions);
  if (!transactionsAreFine) {
    missingInfo.push(MissingChargeInfo.Transactions);
  }

  // validate description
  const descriptionIsFine = (charge.user_description?.trim().length ?? 0) > 0;
  if (!descriptionIsFine) {
    missingInfo.push(MissingChargeInfo.Description);
  }

  // validate tags
  const tagsAreFine = isEnrichedFilteredCharge(charge)
    ? (charge.tags ?? []).length > 0
    : (await injector.get(ChargeTagsProvider).getTagsByChargeIDLoader.load(charge.id)).length > 0;
  if (!tagsAreFine) {
    missingInfo.push(MissingChargeInfo.Tags);
  }

  // validate vat
  const isVATlessBusiness =
    charge.optional_vat ||
    (business &&
      (business.country !== adminContext.locality ||
        business.exempt_dealer ||
        business.optional_vat));
  const vatIsFine =
    !shouldHaveDocuments ||
    isGeneralFees ||
    (documentsVatAmount != null && (isVATlessBusiness || documentsVatAmount !== 0));
  if (!vatIsFine) {
    missingInfo.push(MissingChargeInfo.Vat);
  }

  // validate tax category
  const shouldHaveTaxCategory = ![
    ChargeTypeEnum.Salary,
    ChargeTypeEnum.InternalTransfer,
    ChargeTypeEnum.ForeignSecurities,
  ].includes(chargeType);
  const taxCategoryIsFine = !shouldHaveTaxCategory || !!taxCategoryId;
  if (!taxCategoryIsFine) {
    missingInfo.push(MissingChargeInfo.TaxCategory);
  }

  //TODO(Gil): validate balance
  //TODO(Gil): validate ledger

  const allFine =
    documentsAreFine &&
    businessIsFine &&
    descriptionIsFine &&
    tagsAreFine &&
    vatIsFine &&
    transactionsAreFine &&
    taxCategoryIsFine;

  return {
    isValid: allFine,
    missingInfo,
  };
};
