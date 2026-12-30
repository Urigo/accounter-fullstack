import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import type {
  Maybe,
  ResolverFn,
  ResolversParentTypes,
  ResolversTypes,
} from '../../../__generated__/types.js';
import { formatAmount } from '../../../shared/helpers/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { ChargesProvider } from '../../charges/providers/charges.provider.js';
import { DocumentsProvider } from '../../documents/providers/documents.provider.js';
import { BusinessesProvider } from '../../financial-entities/providers/businesses.provider.js';
import { FinancialEntitiesProvider } from '../../financial-entities/providers/financial-entities.provider.js';
import { extractTransactionSecurityKeys } from '../../foreign-securities/helpers/security-key.helper.js';
import { SecurityBusinessesProvider } from '../../foreign-securities/providers/security-businesses.provider.js';
import {
  matchBusinessByBeneficiary,
  withBusiness,
} from '../helpers/beneficiary-matching.helper.js';
import {
  extractInvoiceNumbers,
  matchCustomerByInvoice,
} from '../helpers/payment-reference.helper.js';
import { matchBusinessBySuggestions } from '../helpers/suggestion-rules.helper.js';
import { OwnTransfersProvider } from '../providers/own-transfers.provider.js';
import { TransactionsProvider } from '../providers/transactions.provider.js';
import { TransferOrdersProvider } from '../providers/transfer-orders.provider.js';
import type { TransactionsModule } from '../types.js';

type Suggestion = Omit<Awaited<ResolversTypes['TransactionSuggestions']>, 'business'> & {
  business: string;
};

/** The admin context's business of the bank, for the origins whose conversions the bank makes. */
const BANK_BUSINESS_BY_SOURCE_ORIGIN: Partial<
  Record<string, 'poalimBusinessId' | 'otsarHahayalBusinessId'>
> = {
  POALIM: 'poalimBusinessId',
  OTSAR_HAHAYAL: 'otsarHahayalBusinessId',
};

/** The business suggested for a transaction that has none, by id; null when there is none to suggest. */
export async function suggestTransactionBusinessId(
  injector: Injector,
  transactionId: string,
): Promise<string | null> {
  return (await missingInfoSuggestions(transactionId, injector))?.business ?? null;
}

const missingInfoSuggestions = async (
  transactionId: ResolversParentTypes['CommonTransaction'],
  injector: Injector,
): Promise<Maybe<Suggestion>> => {
  const adminContext = await injector.get(AdminContextProvider).getVerifiedAdminContext();
  const {
    poalimBusinessId,
    etherScanBusinessId,
    krakenBusinessId,
    etanaBusinessId,
    payoneerBusinessId,
    isracardBusinessId,
    otsarHahayalBusinessId,
    otsarHahayalCreditCardBusinessId,
  } = adminContext.financialAccounts;

  const transaction = await injector
    .get(TransactionsProvider)
    .transactionByIdLoader.load(transactionId);

  if (transaction.business_id) {
    return null;
  }

  if (transaction.is_fee) {
    if (transaction.source_description?.includes('Swift')) {
      const { swiftBusinessId } = adminContext.financialAccounts;
      if (!swiftBusinessId) {
        throw new Error('Swift business is not set');
      }
      return {
        business: swiftBusinessId,
      };
    }
    switch (transaction.source_origin) {
      case 'ETANA': {
        if (!etanaBusinessId) {
          throw new Error('Etana business is not set');
        }
        return {
          business: etanaBusinessId,
        };
      }
      case 'PAYONEER': {
        if (!payoneerBusinessId) {
          throw new Error('Payoneer business is not set');
        }
        return {
          business: payoneerBusinessId,
        };
      }
      case 'ETHERSCAN': {
        if (!etherScanBusinessId) {
          throw new Error('EtherScan business is not set');
        }
        return {
          business: etherScanBusinessId,
        };
      }
      case 'KRAKEN': {
        if (!krakenBusinessId) {
          throw new Error('Kraken business is not set');
        }
        return {
          business: krakenBusinessId,
        };
      }
      case 'POALIM': {
        if (!poalimBusinessId) {
          throw new Error('Poalim business is not set');
        }
        return {
          business: poalimBusinessId,
        };
      }
      case 'ISRACARD': {
        if (!isracardBusinessId) {
          throw new Error('Isracard business is not set');
        }
        return {
          business: isracardBusinessId,
        };
      }
      case 'OTSAR_HAHAYAL': {
        if (!otsarHahayalBusinessId) {
          throw new Error('Otsar Hahayal business is not set');
        }
        return {
          business: otsarHahayalBusinessId,
        };
      }
      case 'OTSAR_HAHAYAL_CREDIT_CARD': {
        if (!otsarHahayalCreditCardBusinessId) {
          throw new Error('Otsar Hahayal Credit Card business is not set');
        }
        return {
          business: otsarHahayalCreditCardBusinessId,
        };
      }
    }
  }

  // A conversion is made with the bank that holds the account, whatever its free-text memo says.
  // The memo often names what the money was converted for ("deel dec"), which the phrases of that
  // business would otherwise claim.
  const conversionBank = BANK_BUSINESS_BY_SOURCE_ORIGIN[transaction.source_origin ?? ''];
  const conversionBankId = conversionBank && adminContext.financialAccounts[conversionBank];
  if (conversionBankId && transaction.charge_id) {
    const charge = await injector
      .get(ChargesProvider)
      .getChargeByIdLoader.load(transaction.charge_id);
    if (charge?.type === 'CONVERSION') {
      return {
        business: conversionBankId,
      };
    }
  }

  // A securities trade names the security it traded — in its description, or for a domestic trade
  // in its reference. That key resolves to one business, which is a stronger signal than any
  // phrase — and stronger than the POALIM description heuristics further down, which would
  // otherwise claim it for the bank.
  // Only for the main transaction: the fee row is Poalim's, and it never gets here.
  const securityKeys = extractTransactionSecurityKeys(transaction);
  if (securityKeys.length === 1) {
    const securityBusiness = await injector
      .get(SecurityBusinessesProvider)
      .getSecurityBusinessByIdentifierLoader.load({
        // The transaction's own owner, not the session's: a Poalim key is unique only within an
        // owner, so the same security traded by two of a tenant's businesses would otherwise
        // resolve to whichever row won the batch.
        ownerId: transaction.owner_id,
        type: 'POALIM_SECURITY_KEY',
        value: securityKeys[0],
      });
    if (securityBusiness) {
      return {
        business: securityBusiness.id,
      };
    }
  }

  // A foreign transfer whose bank order is known names its beneficiary: who it paid is a far
  // stronger signal than the free-text reference the statement row carries. An order that fits
  // no single business still rules out the description heuristics below that would take the
  // transfer for a bank fee.
  const transferOrder = await injector
    .get(TransferOrdersProvider)
    .getTransferOrderByTransactionIdLoader.load(transactionId);
  if (transferOrder) {
    const [history, businesses, savedBeneficiaries] = await Promise.all([
      injector.get(TransferOrdersProvider).getBeneficiaryHistory(transaction.owner_id),
      injector.get(BusinessesProvider).getAllBusinesses(),
      injector.get(TransferOrdersProvider).getSavedBeneficiaryBusinesses(transaction.owner_id),
    ]);
    const match = matchBusinessByBeneficiary(
      {
        name: transferOrder.beneficiary_name,
        account: transferOrder.beneficiary_account,
        beneficiaryId: transferOrder.beneficiary_id,
      },
      history,
      businesses,
      withBusiness(savedBeneficiaries),
    );
    if (match) {
      return {
        business: match.businessId,
      };
    }
  }

  const description = transaction.source_description?.trim() ?? '';

  // The business's own phrases and rules come before the built-in heuristics below
  const suggestedBusinessId = matchBusinessBySuggestions(
    {
      description,
      amount: formatAmount(transaction.amount),
      sourceOrigin: transaction.source_origin,
    },
    await injector.get(BusinessesProvider).getBusinessSuggestionData(),
  );
  if (suggestedBusinessId) {
    return {
      business: suggestedBusinessId,
    };
  }

  if (!transaction.is_fee) {
    // A transfer between the owner's own accounts: the other side is the other account's provider
    const transferCounterparty = await injector
      .get(OwnTransfersProvider)
      .suggestCounterparty(transaction);
    if (transferCounterparty) {
      return {
        business: transferCounterparty,
      };
    }

    // An incoming payment that names the invoice it pays comes from that invoice's customer
    const amount = formatAmount(transaction.amount);
    const invoiceNumbers = amount > 0 ? extractInvoiceNumbers(description) : [];
    if (invoiceNumbers.length > 0) {
      const { getIssuedInvoicesByNumberLoader } = injector.get(DocumentsProvider);
      const invoices = await Promise.all(
        invoiceNumbers.map(serialNumber =>
          getIssuedInvoicesByNumberLoader.load({ ownerId: transaction.owner_id, serialNumber }),
        ),
      );
      const customerId = matchCustomerByInvoice(
        { amount, currency: transaction.currency },
        invoices.flat(),
      );
      if (customerId) {
        return {
          business: customerId,
        };
      }
    }
  }

  switch (transaction.source_origin) {
    case 'ETANA': {
      if (!etanaBusinessId) {
        throw new Error('Etana business is not set');
      }
      if (transaction.is_fee || /\bfee\b/.test(description.toLowerCase())) {
        return {
          business: etanaBusinessId,
        };
      }
      const amount = formatAmount(transaction.amount);
      if (poalimBusinessId && amount < 0) {
        return {
          business: poalimBusinessId,
        };
      }
      if (krakenBusinessId && amount > 0) {
        return {
          business: krakenBusinessId,
        };
      }
      break;
    }
    case 'ETHERSCAN': {
      if (!etherScanBusinessId) {
        throw new Error('EtherScan business is not set');
      }
      if (transaction.is_fee || /\bfee\b/.test(description.toLowerCase())) {
        return {
          business: etherScanBusinessId,
        };
      }
      const amount = formatAmount(transaction.amount);
      if (krakenBusinessId && amount < 0) {
        return {
          business: krakenBusinessId,
        };
      }
      break;
    }
    case 'KRAKEN': {
      if (!krakenBusinessId) {
        throw new Error('Kraken business is not set');
      }
      if (
        transaction.is_fee ||
        /\bfee\b/.test(description.toLowerCase()) ||
        /\btrade\b/.test(description.toLowerCase())
      ) {
        return {
          business: krakenBusinessId,
        };
      }
      const amount = formatAmount(transaction.amount);
      if (etanaBusinessId && amount < 0) {
        return {
          business: etanaBusinessId,
        };
      }
      if (etherScanBusinessId && amount > 0) {
        return {
          business: etherScanBusinessId,
        };
      }
      break;
    }
  }

  if (
    poalimBusinessId &&
    !transferOrder &&
    (description.includes('ע\' העברת מט"ח') ||
      (description.includes('העברת מט"ח') && Math.abs(formatAmount(transaction.amount)) < 400) ||
      (description.includes('מטח') && Math.abs(formatAmount(transaction.amount)) < 400) ||
      description.includes('F.C.COM') ||
      description.includes('ע.מפעולות-ישיר') ||
      description.includes('ריבית חובה') ||
      description.includes('FEE'))
  ) {
    return {
      business: poalimBusinessId,
    };
  }
  if (poalimBusinessId && description.includes('ריבית זכות')) {
    return {
      business: poalimBusinessId,
    };
  }
  if (poalimBusinessId && description.includes('פועלים- דמי כרטיס')) {
    return {
      business: poalimBusinessId,
    };
  }
  return null;
};

function missingInfoSuggestionsWrapper(
  ...args: Parameters<
    ResolverFn<
      Maybe<ResolversTypes['TransactionSuggestions']>,
      ResolversParentTypes['ConversionTransaction'],
      GraphQLModules.Context,
      object
    >
  >
) {
  return missingInfoSuggestions(args[0], args[2].injector).then(res => {
    if (res && 'business' in res) {
      return {
        ...res,
        business: args[2].injector
          .get(FinancialEntitiesProvider)
          .getFinancialEntityByIdLoader.load(res.business),
      } as ResolversTypes['TransactionSuggestions'];
    }
    return res;
  });
}

export const transactionSuggestionsResolvers: TransactionsModule.Resolvers = {
  Query: {
    similarTransactions: async (_, { transactionId, withMissingInfo = false }, { injector }) => {
      if (!transactionId?.trim()) {
        throw new GraphQLError('Transaction ID is required');
      }

      const mainTransactionPromise = injector
        .get(TransactionsProvider)
        .transactionByIdLoader.load(transactionId)
        .catch(e => {
          console.error('Error fetching transaction', { transactionId, error: e });
          throw new GraphQLError('Error fetching transaction');
        });

      const chargePromise = injector
        .get(ChargesProvider)
        .getChargeByTransactionIdLoader.load(transactionId)
        .catch(e => {
          console.error('Error fetching charge', { transactionId, error: e });
          throw new GraphQLError('Error fetching charge');
        });

      const [mainTransaction, charge] = await Promise.all([mainTransactionPromise, chargePromise]);

      if (!mainTransaction) {
        throw new GraphQLError(`Transaction not found: ${transactionId}`);
      }
      if (!charge) {
        throw new GraphQLError(`Charge not found for transaction: ${transactionId}`);
      }

      const similarTransactions = await injector
        .get(TransactionsProvider)
        .getSimilarTransactions({
          details: mainTransaction.source_description,
          counterAccount: mainTransaction.counter_account,
          withMissingInfo,
          ownerId: charge.owner_id,
        })
        .catch(e => {
          console.error('Error fetching similar transactions:', {
            transactionId,
            details: mainTransaction.source_description,
            counterAccount: mainTransaction.counter_account,
            error: e.message,
          });
          throw new GraphQLError('Error fetching similar transactions');
        });
      return similarTransactions.map(txn => txn.id);
    },
  },
  ConversionTransaction: {
    missingInfoSuggestions: missingInfoSuggestionsWrapper,
  },
  CommonTransaction: {
    missingInfoSuggestions: missingInfoSuggestionsWrapper,
  },
};
