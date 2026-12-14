import type { Currency } from '../../../../shared/enums.js';
import { formatStringifyAmount } from '../../../../shared/helpers/index.js';
import type { LedgerProto, StrictLedgerProto } from '../../../../shared/types/index.js';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import {
  calculateTotalAmount,
  getChargeBusinesses,
  getChargeDocumentsMeta,
  getChargeTaxCategoryId,
} from '../../../charges/helpers/common.helper.js';
import {
  getDeelBusinessId,
  getDeelEmployeeId,
  isDeelDocument,
} from '../../../deel/helpers/deel.helper.js';
import { DepreciationDisposalsProvider } from '../../../depreciation/providers/depreciation-disposals.provider.js';
import { DepreciationProvider } from '../../../depreciation/providers/depreciation.provider.js';
import { DocumentsProvider } from '../../../documents/providers/documents.provider.js';
import { BusinessesProvider } from '../../../financial-entities/providers/businesses.provider.js';
import { SalaryReimbursementsProvider } from '../../../payroll/providers/salary-reimbursements.provider.js';
import { TransactionsProvider } from '../../../transactions/providers/transactions.provider.js';
import type { currency } from '../../../transactions/types.js';
import {
  getExchangeDates,
  isRefundCharge,
  isZeroAmountDocument,
  ledgerEntriesFromMainTransaction,
  ledgerEntryFromBalanceCancellation,
  ledgerEntryFromDocument,
} from '../../helpers/common-charge-ledger.helper.js';
import { handleCrossYearLedgerEntries } from '../../helpers/cross-year-ledger.helper.js';
import {
  checkDisposalProceeds,
  generateDepreciationDisposalsLedger,
} from '../../helpers/depreciation-disposal-ledger.helper.js';
import {
  generateCostRefundExchangeLedger,
  getLedgerAccountName,
  hasForeignCurrencyRefunds,
} from '../../helpers/depreciation-refund-exchange-ledger.helper.js';
import { validateExchangeRate } from '../../helpers/exchange-ledger.helper.js';
import {
  getEntriesFromFeeTransaction,
  splitFeeTransactions,
} from '../../helpers/fee-transactions.js';
import { storeInitialGeneratedRecords } from '../../helpers/ledgrer-storage.helper.js';
import { generateMiscExpensesLedger } from '../../helpers/misc-expenses-ledger.helper.js';
import {
  exchangeRatePointKey,
  getLedgerBalanceInfo,
  LedgerError,
  ledgerProtoToRecordsConverter,
  multipleForeignCurrenciesBalanceEntries,
  updateLedgerBalanceByEntry,
} from '../../helpers/utils.helper.js';
import { BalanceCancellationProvider } from '../../providers/balance-cancellation.provider.js';
import { UnbalancedBusinessesProvider } from '../../providers/unbalanced-businesses.provider.js';
import type { LedgerGenerator } from '../../types.js';

export const generateLedgerRecordsForCommonCharge: LedgerGenerator = async (
  charge,
  { insertLedgerRecordsIfNotExists },
  { injector },
) => {
  const {
    defaultLocalCurrency,
    defaultTaxCategoryId,
    general: {
      taxCategories: { incomeExchangeRateTaxCategoryId, exchangeRateTaxCategoryId },
    },
  } = await injector.get(AdminContextProvider).getVerifiedAdminContext();
  const chargeId = charge.id;

  const errors: Set<string> = new Set();

  try {
    // validate ledger records are balanced
    const ledgerBalance = new Map<
      string,
      {
        amount: number;
        entityId: string;
        foreignAmounts?: Partial<Record<Currency, { local: number; foreign: number }>>;
      }
    >();

    function updateLedgerBalance(entry: LedgerProto) {
      updateLedgerBalanceByEntry(entry, ledgerBalance, defaultLocalCurrency);
    }

    const dates = new Set<string>();
    const currencies = new Set<currency>();

    const [{ invoiceCount, receiptCount }, formattedChargeAmount] = await Promise.all([
      getChargeDocumentsMeta(chargeId, injector),
      calculateTotalAmount(chargeId, injector, defaultLocalCurrency),
    ]);
    const gotRelevantDocuments = invoiceCount + receiptCount > 0;

    const documentsTaxCategoryIdPromise = async () => {
      if (charge.tax_category_id) {
        return charge.tax_category_id;
      }

      const taxCategoryId = await getChargeTaxCategoryId(chargeId, injector);
      if (taxCategoryId) {
        return taxCategoryId;
      }

      if (!gotRelevantDocuments) {
        return undefined;
      }

      errors.add('Tax category not found');
      return defaultTaxCategoryId;
    };

    const documentsPromise = gotRelevantDocuments
      ? injector.get(DocumentsProvider).getDocumentsByChargeIdLoader.load(chargeId)
      : Promise.resolve([]);

    const transactionsPromise = injector
      .get(TransactionsProvider)
      .transactionsByChargeIDLoader.load(chargeId);

    const unbalancedBusinessesPromise = injector
      .get(UnbalancedBusinessesProvider)
      .getChargeUnbalancedBusinessesByChargeIds.load(chargeId);

    const chargeBallanceCancellationsPromise = injector
      .get(BalanceCancellationProvider)
      .getBalanceCancellationByChargesIdLoader.load(chargeId);

    const [
      documentsTaxCategoryId,
      documents,
      transactions,
      unbalancedBusinesses,
      balanceCancellations,
      { mainBusinessId },
    ] = await Promise.all([
      documentsTaxCategoryIdPromise(),
      documentsPromise,
      transactionsPromise,
      unbalancedBusinessesPromise,
      chargeBallanceCancellationsPromise,
      getChargeBusinesses(chargeId, injector),
    ]);

    const entriesPromises: Array<Promise<void>> = [];
    const accountingLedgerEntries: LedgerProto[] = [];
    const financialAccountLedgerEntries: StrictLedgerProto[] = [];
    const feeFinancialAccountLedgerEntries: LedgerProto[] = [];
    const miscLedgerEntries: LedgerProto[] = [];
    // the misc-expense entries, also kept in `feeFinancialAccountLedgerEntries`
    const miscExpensesLedgerEntries: LedgerProto[] = [];

    // whether the charge bought an asset recorded in a foreign currency: its cost basis is fixed at
    // the activation date's rate, so the asset account must not absorb the difference to the
    // payment's rate (the asset account keeps the charge's own rate: a known gap against the cost
    // basis when activation is on another date, Urigo/accounter-fullstack#5196).
    // Assets recorded in the local currency keep their stored amount, and their charges keep
    // booking the difference to the documents' tax category.
    // the business that represents Deel in the tenant's books, read only for charges with documents
    let deelBusinessIdPromise: Promise<string> | undefined = undefined;
    const deelBusinessId = () => {
      deelBusinessIdPromise ??= getDeelBusinessId(injector);
      return deelBusinessIdPromise;
    };

    let foreignCurrencyAssetsPromise: Promise<boolean> | undefined = undefined;
    const chargeHasForeignCurrencyAssets = () => {
      foreignCurrencyAssetsPromise ??= injector
        .get(DepreciationProvider)
        .getDepreciationRecordsByChargeIdLoader.load(chargeId)
        .then(records =>
          records.some(record => !!record.currency && record.currency !== defaultLocalCurrency),
        );
      return foreignCurrencyAssetsPromise;
    };

    // generate ledger from documents
    if (gotRelevantDocuments) {
      // Get all relevant documents for charge
      const relevantDocuments = documents.filter(d =>
        ['INVOICE', 'INVOICE_RECEIPT', 'CREDIT_INVOICE'].includes(d.type),
      );

      // if no relevant documents found and business can settle with receipts, look for receipts
      if (!relevantDocuments.length && mainBusinessId) {
        const business = await injector
          .get(BusinessesProvider)
          .getBusinessByIdLoader.load(mainBusinessId);
        if (business?.can_settle_with_receipt) {
          relevantDocuments.push(...documents.filter(d => d.type === 'RECEIPT'));
        }
      }

      // for each invoice - generate accounting ledger entry
      const documentsEntriesPromises = relevantDocuments.map(async document => {
        if (!documentsTaxCategoryId || isZeroAmountDocument(document)) {
          return;
        }

        return ledgerEntryFromDocument(
          injector,
          document,
          charge,
          charge.owner_id,
          documentsTaxCategoryId!,
        )
          .then(async ledgerEntry => {
            await getDeelEmployeeId(
              injector,
              document,
              ledgerEntry,
              miscLedgerEntries,
              updateLedgerBalance,
              await deelBusinessId(),
            );
            accountingLedgerEntries.push(ledgerEntry);
            updateLedgerBalance(ledgerEntry);
            dates.add(exchangeRatePointKey(ledgerEntry));
            currencies.add(ledgerEntry.currency);
          })
          .catch(e => {
            if (e instanceof LedgerError) {
              errors.add(e.message);
            } else {
              throw e;
            }
          });
      });

      entriesPromises.push(...documentsEntriesPromises);
    }

    // generate ledger from transactions
    if (transactions.length > 0) {
      const { mainTransactions, feeTransactions } = splitFeeTransactions(transactions);

      // for each transaction, create a ledger record
      const mainTransactionsPromises = mainTransactions.map(async transaction => {
        // one entry, or one per card statement a bank debit is linked to
        const ledgerEntries = await ledgerEntriesFromMainTransaction(
          transaction,
          injector,
          chargeId,
          charge.owner_id,
          mainBusinessId ?? undefined,
          gotRelevantDocuments,
        ).catch(e => {
          if (e instanceof LedgerError) {
            errors.add(e.message);
          } else {
            throw e;
          }
        });

        if (!ledgerEntries) {
          return;
        }

        for (const ledgerEntry of ledgerEntries) {
          financialAccountLedgerEntries.push(ledgerEntry);
          updateLedgerBalance(ledgerEntry);
          dates.add(exchangeRatePointKey(ledgerEntry));
          currencies.add(ledgerEntry.currency);
        }
      });

      // create a ledger record for fee transactions
      const feeTransactionsPromises = feeTransactions.map(async transaction => {
        const ledgerEntries = await getEntriesFromFeeTransaction(
          transaction,
          charge,
          injector,
        ).catch(e => {
          if (e instanceof LedgerError) {
            errors.add(e.message);
          } else {
            throw e;
          }
        });

        if (!ledgerEntries) {
          return;
        }

        feeFinancialAccountLedgerEntries.push(...ledgerEntries);
        ledgerEntries.map(ledgerEntry => {
          updateLedgerBalance(ledgerEntry);
          dates.add(exchangeRatePointKey(ledgerEntry));
          currencies.add(ledgerEntry.currency);
        });
      });

      entriesPromises.push(...mainTransactionsPromises, ...feeTransactionsPromises);
    }

    // generate ledger from misc expenses
    const expensesLedgerPromise = generateMiscExpensesLedger(charge, injector).then(entries => {
      entries.map(entry => {
        entry.ownerId = charge.owner_id;
        feeFinancialAccountLedgerEntries.push(entry);
        miscExpensesLedgerEntries.push(entry);
        updateLedgerBalance(entry);
        dates.add(exchangeRatePointKey(entry));
        currencies.add(entry.currency);
      });
    });
    entriesPromises.push(expensesLedgerPromise);

    await Promise.all(entriesPromises);

    // whether the charge carries cost refunds entered in an asset's foreign currency and booked by
    // their record against the counterparty: they convert at the asset's cost-basis rate, so the
    // counterparty's local gap to the payment's rate is an exchange-rate difference
    let foreignCounterpartyRefunds = false;

    // generate ledger for disposals of depreciated assets this charge carries the money for, once
    // the charge's own entries are in: they tell how the charge booked each refund
    const disposals = await injector
      .get(DepreciationDisposalsProvider)
      .getDisposalsByChargeIdLoader.load(chargeId);
    if (disposals.length > 0) {
      // the charge's own entries: documents, transactions, fees and misc expenses
      const chargeEntries = [
        ...accountingLedgerEntries,
        ...financialAccountLedgerEntries,
        ...feeFinancialAccountLedgerEntries,
      ];
      const proceedsAccountId =
        charge.tax_category_id ?? (await getChargeTaxCategoryId(chargeId, injector));
      const {
        entries,
        errors: disposalErrors,
        expectedProceeds,
        proceedsDisposals,
        counterpartyRefunds,
        proceedsToAssetAccount,
      } = await generateDepreciationDisposalsLedger(
        disposals,
        charge,
        injector,
        proceedsAccountId,
        chargeEntries,
        mainBusinessId,
        accountingLedgerEntries,
      );
      foreignCounterpartyRefunds = hasForeignCurrencyRefunds(counterpartyRefunds);
      for (const error of disposalErrors) {
        errors.add(error);
      }
      const addDisposalEntry = (entry: LedgerProto) => {
        feeFinancialAccountLedgerEntries.push(entry);
        updateLedgerBalance(entry);
      };
      for (const entry of entries) {
        addDisposalEntry(entry);
      }

      // the charge must carry the money for the sales and cost refunds booked to its tax category:
      // its documents only, when the tax category is the asset account, whose other movements
      // (such as the refund of an asset that isn't depreciated) are meant to leave a balance there
      const proceedsEntries = proceedsToAssetAccount ? accountingLedgerEntries : chargeEntries;
      if (proceedsAccountId && expectedProceeds != null) {
        if (hasForeignCurrencyRefunds(proceedsDisposals)) {
          // refunds entered in an asset's foreign currency are checked in that currency instead,
          // and the local-currency gap left in the refund account is their exchange-rate difference
          const { entries: exchangeEntries, errors: refundExchangeErrors } =
            await generateCostRefundExchangeLedger({
              disposals: proceedsDisposals,
              proceedsAccountId,
              expectedProceeds,
              charge,
              chargeEntries: proceedsEntries,
              injector,
            });
          for (const error of refundExchangeErrors) {
            errors.add(error);
          }
          for (const entry of exchangeEntries) {
            addDisposalEntry(entry);
          }
        } else {
          const error = checkDisposalProceeds({
            expectedProceeds,
            proceedsAccountId,
            proceedsAccountName: await getLedgerAccountName(injector, proceedsAccountId),
            chargeEntries: proceedsEntries,
          });
          if (error) {
            errors.add(error);
          }
        }
      }
    }

    // generate ledger from balance cancellation
    for (const balanceCancellation of balanceCancellations) {
      try {
        const ledgerEntry = await ledgerEntryFromBalanceCancellation(
          balanceCancellation,
          ledgerBalance,
          financialAccountLedgerEntries,
          chargeId,
          charge.owner_id,
          injector,
        );

        miscLedgerEntries.push(ledgerEntry);
        updateLedgerBalance(ledgerEntry);
      } catch (e) {
        if (e instanceof LedgerError) {
          errors.add(e.message);
          continue;
        } else {
          throw e;
        }
      }
    }

    const allowedUnbalancedBusinesses = new Set(
      unbalancedBusinesses.map(({ business_id }) => business_id),
    );
    // an employee's expense refunded with a salary stays owed here: the salary charge pays it
    for (const { employee_id } of await injector
      .get(SalaryReimbursementsProvider)
      .getByReimbursedChargeId(charge.id)) {
      allowedUnbalancedBusinesses.add(employee_id);
    }

    // a charge settled without bank rows (fees paid from prepaid credits, say) is paid by its misc
    // expenses: they stand in for the transactions when balancing currencies and dating the
    // exchange-rate record
    const paymentLedgerEntries: LedgerProto[] = financialAccountLedgerEntries.length
      ? financialAccountLedgerEntries
      : miscExpensesLedgerEntries;

    // multiple currencies balance
    const businessBalance = ledgerBalance.get(mainBusinessId ?? '');
    if (
      mainBusinessId &&
      Object.keys(businessBalance?.foreignAmounts ?? {}).length >
        (charge.invoice_payment_currency_diff ? 0 : 1)
    ) {
      const transactionEntries = paymentLedgerEntries.filter(entry => {
        if ([entry.creditAccountID1, entry.debitAccountID1].includes(mainBusinessId)) return true;
        return false;
      });
      const documentEntries = accountingLedgerEntries.filter(entry => {
        if ([entry.creditAccountID1, entry.debitAccountID1].includes(mainBusinessId)) return true;
        return false;
      });

      try {
        const entries = await multipleForeignCurrenciesBalanceEntries(
          injector,
          defaultLocalCurrency,
          documentEntries,
          transactionEntries,
          charge,
          businessBalance!.foreignAmounts!,
          charge.invoice_payment_currency_diff ?? false,
        );
        for (const ledgerEntry of entries) {
          miscLedgerEntries.push(ledgerEntry);
          updateLedgerBalance(ledgerEntry);
        }
      } catch (e) {
        if (e instanceof LedgerError) {
          errors.add(e.message);
        } else {
          throw e;
        }
      }
    }

    // Add ledger completion entries
    const { balanceSum, isBalanced, unbalancedEntities, financialEntities } =
      await getLedgerBalanceInfo(injector, ledgerBalance, undefined, allowedUnbalancedBusinesses);
    if (errors.size) {
      const records = [
        ...financialAccountLedgerEntries,
        ...feeFinancialAccountLedgerEntries,
        ...accountingLedgerEntries,
        ...miscLedgerEntries,
      ];
      if (records.length && insertLedgerRecordsIfNotExists) {
        await storeInitialGeneratedRecords(charge.id, records, injector);
      }
      return {
        records: ledgerProtoToRecordsConverter(records),
        charge,
        balance: { balanceSum, isBalanced, unbalancedEntities },
        errors: Array.from(errors),
      };
    }
    if (Math.abs(balanceSum) > 0.005) {
      errors.add(
        `Failed to balance: ${formatStringifyAmount(balanceSum)} diff; ${unbalancedEntities.map(entity => entity.entityId).join(', ')} are not balanced`,
      );
    } else if (!isBalanced) {
      // check if business doesn't require documents
      if (!accountingLedgerEntries.length && mainBusinessId) {
        const business = await injector
          .get(BusinessesProvider)
          .getBusinessByIdLoader.load(mainBusinessId);
        if (business?.no_invoices_required) {
          const unbalancedBusinesses = unbalancedEntities.find(b => b.entityId === business.id);
          if (unbalancedBusinesses) {
            errors.add(`Business "${business.name}" is unbalanced (in the scope of this charge)`);
          } else {
            errors.add('Some businesses are not balanced in the scope of this charge');
          }
          const records = [...financialAccountLedgerEntries, ...feeFinancialAccountLedgerEntries];

          if (insertLedgerRecordsIfNotExists) {
            await storeInitialGeneratedRecords(charge.id, records, injector);
          }

          return {
            records: ledgerProtoToRecordsConverter(records),
            charge,
            balance: { balanceSum, isBalanced, unbalancedEntities },
            errors: Array.from(errors),
          };
        }
      }

      // check if exchange rate record is needed
      const hasMultipleDates = dates.size > 1;
      const foreignCurrencyCount = currencies.size - (currencies.has(defaultLocalCurrency) ? 1 : 0);

      const mightRequireExchangeRateRecord =
        (hasMultipleDates && !!foreignCurrencyCount) ||
        foreignCurrencyCount >= 2 ||
        (foreignCounterpartyRefunds && financialAccountLedgerEntries.length > 0);
      const unbalancedBusinesses = unbalancedEntities.filter(
        ({ entityId }) =>
          financialEntities.some(fe => fe.id === entityId && fe.type === 'business') &&
          !allowedUnbalancedBusinesses.has(entityId),
      );

      // a charge with neither transactions nor misc expenses has nothing that paid it: when its
      // documents cancel each other out (an invoice and its credit note), they date the record
      const settledByDocuments = paymentLedgerEntries.length === 0;
      const exchangeAnchorEntries = settledByDocuments
        ? accountingLedgerEntries
        : paymentLedgerEntries;

      if (
        mightRequireExchangeRateRecord &&
        unbalancedBusinesses.length === 1 &&
        exchangeAnchorEntries.length > 0
      ) {
        const transactionEntry = exchangeAnchorEntries[0];
        const entryDate = getExchangeDates(exchangeAnchorEntries);

        const { entityId, balance } = unbalancedBusinesses[0];
        const amount = Math.abs(balance.raw);
        const isCreditorCounterparty = balance.raw < 0;

        let exchangeRateEntry = accountingLedgerEntries.find(entry =>
          [entry.creditAccountID1, entry.debitAccountID1].includes(entityId),
        );

        let exchangeRateTaxCategory: string | undefined = undefined;
        let deelCharge = false;
        if (documents.length > 0) {
          const deelBusinessIdValue = await deelBusinessId();
          deelCharge = documents.some(doc => isDeelDocument(doc, deelBusinessIdValue));
        }

        if (deelCharge) {
          exchangeRateEntry ||= miscLedgerEntries.find(entry =>
            [entry.creditAccountID1, entry.debitAccountID1].includes(entityId),
          );
        }

        // a foreign-currency asset purchase entered as misc expenses (no documents): the payment's
        // rate difference goes to exchange rates, so the asset account keeps the misc expenses'
        // rate (the cost basis is at the activation date's rate; see
        // Urigo/accounter-fullstack#5196 for the gap when the dates differ)
        let fromDepreciatedMiscExpenses = false;
        if (!exchangeRateEntry) {
          const miscExpenseEntry = miscExpensesLedgerEntries.find(entry =>
            [entry.creditAccountID1, entry.debitAccountID1].includes(entityId),
          );
          if (miscExpenseEntry && (await chargeHasForeignCurrencyAssets())) {
            exchangeRateEntry = miscExpenseEntry;
            fromDepreciatedMiscExpenses = true;
          }
        }

        if (exchangeRateEntry) {
          if (fromDepreciatedMiscExpenses) {
            exchangeRateTaxCategory = exchangeRateTaxCategoryId;
          } else if (documentsTaxCategoryId) {
            // a foreign-currency asset's account keeps the document date's rate: the difference to
            // the payment's rate goes to exchange rates (the cost basis is at the activation date's
            // rate; see Urigo/accounter-fullstack#5196 for the gap when the dates differ)
            exchangeRateTaxCategory = (await chargeHasForeignCurrencyAssets())
              ? exchangeRateTaxCategoryId
              : documentsTaxCategoryId;
          } else {
            exchangeRateTaxCategory =
              exchangeRateEntry.debitAccountID1 === entityId
                ? exchangeRateEntry.creditAccountID1
                : exchangeRateEntry.debitAccountID1;
          }

          if (deelCharge) {
            // If Deel - override to generic exchange rate tax category
            exchangeRateTaxCategory = exchangeRateTaxCategoryId;
          }

          const isRefund = isRefundCharge(charge.user_description);
          const isIncomeCharge =
            !isRefund && !!formattedChargeAmount && formattedChargeAmount.raw > 0;
          if (isIncomeCharge) {
            exchangeRateTaxCategory = incomeExchangeRateTaxCategoryId;
          }
        } else if (charge.documents_optional_flag) {
          exchangeRateTaxCategory = exchangeRateTaxCategoryId;
        }

        // documents that cancel each other out leave the counterparty off only by their rates: the
        // difference is an exchange-rate one, on income when the first document billed the
        // counterparty (a customer), on expenses when it billed us
        if (settledByDocuments && exchangeRateTaxCategory) {
          const firstDocumentEntry = accountingLedgerEntries
            .filter(entry => [entry.creditAccountID1, entry.debitAccountID1].includes(entityId))
            .sort((a, b) => a.invoiceDate.localeCompare(b.invoiceDate))[0];
          exchangeRateTaxCategory =
            firstDocumentEntry?.debitAccountID1 === entityId
              ? incomeExchangeRateTaxCategoryId
              : exchangeRateTaxCategoryId;
        }

        // the counterparty of cost refunds booked by their record, at the assets' cost-basis rate:
        // its gap to the payment's rate goes to exchange rates, as a credit note's would
        if (foreignCounterpartyRefunds && entityId === mainBusinessId) {
          exchangeRateTaxCategory = exchangeRateTaxCategoryId;
        }

        // validate exchange rate

        const validation = validateExchangeRate(
          entityId,
          [
            ...accountingLedgerEntries,
            ...financialAccountLedgerEntries,
            ...feeFinancialAccountLedgerEntries,
            ...miscLedgerEntries,
          ],
          balance.raw,
          defaultLocalCurrency,
        );
        if (validation === true) {
          if (exchangeRateTaxCategory) {
            const ledgerEntry: StrictLedgerProto = {
              id: transactionEntry.id + '|fee', // NOTE: this field is dummy
              creditAccountID1: isCreditorCounterparty ? entityId : exchangeRateTaxCategory,
              localCurrencyCreditAmount1: amount,
              debitAccountID1: isCreditorCounterparty ? exchangeRateTaxCategory : entityId,
              localCurrencyDebitAmount1: amount,
              description: 'Exchange ledger record',
              isCreditorCounterparty,
              invoiceDate: entryDate,
              valueDate: entryDate,
              currency: defaultLocalCurrency,
              ownerId: transactionEntry.ownerId,
              chargeId,
            };
            miscLedgerEntries.push(ledgerEntry);
            updateLedgerBalance(ledgerEntry);
          } else {
            errors.add(
              `Failed to locate tax category for exchange rate for business ID="${entityId}"`,
            );
          }
        } else {
          errors.add(validation);
        }
      } else {
        errors.add(
          `Failed to balance: ${
            hasMultipleDates ? 'Dates are different' : 'Dates are consistent'
          } and ${foreignCurrencyCount ? 'currencies are foreign' : 'currencies are local'}`,
        );
      }
    }

    const crossYearLedgerEntries = await handleCrossYearLedgerEntries(
      charge,
      injector,
      accountingLedgerEntries,
    );

    const records = [
      ...(crossYearLedgerEntries ?? accountingLedgerEntries),
      ...financialAccountLedgerEntries,
      ...feeFinancialAccountLedgerEntries,
      ...miscLedgerEntries,
    ];

    if (insertLedgerRecordsIfNotExists) {
      await storeInitialGeneratedRecords(charge.id, records, injector);
    }

    const ledgerBalanceInfo = await getLedgerBalanceInfo(
      injector,
      ledgerBalance,
      errors,
      allowedUnbalancedBusinesses,
    );
    return {
      records: ledgerProtoToRecordsConverter(records),
      charge,
      balance: ledgerBalanceInfo,
      errors: Array.from(errors),
    };
  } catch (e) {
    const message = `Failed to generate ledger records for charge ID="${chargeId}"\n${e}`;
    console.error(message);
    return {
      __typename: 'CommonError',
      message,
    };
  }
};
