import { GraphQLError } from 'graphql';
import type { _DOLLAR_defs_Document } from '@accounter/green-invoice-graphql';
import type {
  BillingCycle,
  ContractBillingStatus,
  ResolversTypes,
} from '../../../__generated__/types.js';
import { Currency, DocumentType } from '../../../shared/enums.js';
import { errorSimplifier } from '../../../shared/errors.js';
import {
  addMonthsToTimelessDate,
  endOfTimelessMonth,
  startOfTimelessMonth,
  todayTimelessDate,
} from '../../../shared/helpers/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { GreenInvoiceClientProvider } from '../../app-providers/green-invoice-client.js';
import { createConcurrencyLimit } from '../../app-providers/green-invoice-rate-limit.js';
import {
  getChargeBusinesses,
  getChargeDocumentsMeta,
} from '../../charges/helpers/common.helper.js';
import { ChargesProvider } from '../../charges/providers/charges.provider.js';
import { contractIssueBlocker } from '../../contracts/helpers/contracts.helper.js';
import { ContractsProvider } from '../../contracts/providers/contracts.provider.js';
import { IGetContractsByIdsResult } from '../../contracts/types.js';
import { parseStoredClientIntegrations } from '../../financial-entities/helpers/clients.helper.js';
import { BusinessesProvider } from '../../financial-entities/providers/businesses.provider.js';
import { ClientsProvider } from '../../financial-entities/providers/clients.provider.js';
import {
  convertDocumentInputIntoGreenInvoiceInput,
  getDocumentNameFromGreenInvoiceType,
  normalizeGreenInvoiceDocumentType,
} from '../../green-invoice/helpers/green-invoice.helper.js';
import { TransactionsProvider } from '../../transactions/providers/transactions.provider.js';
import { getDocumentNameFromType } from '../helpers/common.helper.js';
import { describeContractsBilling } from '../helpers/contracts-billing.helper.js';
import { checkDocumentIssue } from '../helpers/issue-check.helper.js';
import {
  convertContractToDraft,
  deduceVatTypeFromBusiness,
  filterAndHandleSwiftTransactions,
  getDocumentDateOutOfTransactions,
  getDraftTypeOutOfIssuedDocument,
  getIncomeRecordsFromDocuments,
  getLinkedDocumentsAttributes,
  getPaymentsAwaitingReceipt,
  getPaymentsFromTransactions,
  getSettledOwnInvoices,
  getTypeFromDocumentsAndTransactions,
  hasOwnInvoice,
  validateDocumentLinkType,
} from '../helpers/issue-document.helper.js';
import {
  issueOnce,
  isUnanswered,
  isUnconfirmed,
  settleAttempts,
} from '../helpers/issue-once.helper.js';
import { DocumentIssueAttemptsProvider } from '../providers/document-issue-attempts.provider.js';
import { DocumentsProvider } from '../providers/documents.provider.js';
import { IssuedDocumentsProvider } from '../providers/issued-documents.provider.js';
import type { DocumentsModule, IGetIssuedDocumentsByIdsResult } from '../types.js';
import { normalizeDocumentType } from './common.js';

/** Few enough for Green Invoice, which takes three requests a second. */
const DOCUMENTS_ISSUED_AT_ONCE = 3;

const NOT_BILLED: ReadonlySet<ContractBillingStatus> = new Set(['TO_ISSUE', 'BLOCKED', 'PENDING']);

export const documentsIssuingResolvers: DocumentsModule.Resolvers = {
  Query: {
    newDocumentDraftByCharge: async (_, { chargeId }, { injector }) => {
      if (!chargeId) {
        throw new GraphQLError('Charge ID is required to fetch document draft');
      }

      const {
        defaultCryptoConversionFiatCurrency,
        financialAccounts: { swiftBusinessId },
        locality,
      } = await injector.get(AdminContextProvider).getVerifiedAdminContext();

      const chargePromise = injector.get(ChargesProvider).getChargeByIdLoader.load(chargeId);
      const documentsPromise = injector
        .get(DocumentsProvider)
        .getDocumentsByChargeIdLoader.load(chargeId);
      const bankTransactionsPromise = injector
        .get(TransactionsProvider)
        .transactionsByChargeIDLoader.load(chargeId);

      const [charge, documents, bankTransactions, { documentsCurrency }, { mainBusinessId }] =
        await Promise.all([
          chargePromise,
          documentsPromise,
          bankTransactionsPromise,
          getChargeDocumentsMeta(chargeId, injector),
          getChargeBusinesses(chargeId, injector),
        ]);

      if (!charge) {
        throw new GraphQLError(`Charge with ID "${chargeId}" not found`);
      }

      // A payment an earlier receipt covers is not receipted again: the draft is for the rest
      const transactions = getPaymentsAwaitingReceipt(
        filterAndHandleSwiftTransactions(bankTransactions, swiftBusinessId),
        bankTransactions,
        documents,
        charge.owner_id,
      );

      const clientPromise = mainBusinessId
        ? injector.get(ClientsProvider).getClientByIdLoader.load(mainBusinessId)
        : Promise.resolve(undefined);

      const issuedDocumentsPromise = injector
        .get(IssuedDocumentsProvider)
        .getIssuedDocumentsByIdLoader.loadMany(documents.map(d => d.id))
        .then(
          res =>
            res.filter(r => {
              if (!r) return false;

              if (r instanceof Error) {
                console.error('Failed to fetch issued document', r);
                return false;
              }

              return true;
            }) as IGetIssuedDocumentsByIdsResult[],
        );
      const openIssuedDocumentsPromise = issuedDocumentsPromise.then(issued =>
        issued.filter(doc => doc.status === 'OPEN'),
      );

      const paymentPromise = getPaymentsFromTransactions(injector, transactions);

      const vatTypePromise = deduceVatTypeFromBusiness(injector, locality, mainBusinessId);

      const [client, issuedDocuments, openIssuedDocuments, payment, vatType] = await Promise.all([
        clientPromise,
        issuedDocumentsPromise,
        openIssuedDocumentsPromise,
        paymentPromise,
        vatTypePromise,
      ]);

      const greenInvoiceDocuments = await Promise.all(
        openIssuedDocuments.map(doc =>
          injector
            .get(GreenInvoiceClientProvider)
            .documentLoader.load(doc.external_id)
            .then(res => {
              if (!res) {
                console.error('Failed to fetch document from Green Invoice', doc.external_id);
                return null;
              }
              return res;
            }),
        ),
      ).then(res => res.filter(Boolean) as _DOLLAR_defs_Document[]);

      const greenInvoiceClientId = parseStoredClientIntegrations(
        client?.integrations ?? {},
      ).greenInvoiceId;
      if (!greenInvoiceClientId) {
        throw new GraphQLError(
          `Green invoice integration missing for business ID="${mainBusinessId}"`,
        );
      }

      // Only the open documents Green Invoice returned: one it failed to return has no lines to
      // copy, and the draft falls back to the payments when none is left
      const income = getIncomeRecordsFromDocuments(greenInvoiceDocuments);

      if (income.length === 0 && transactions.length > 0) {
        income.push(
          ...transactions.map(transaction => ({
            description: transaction.source_description ?? '',
            quantity: 1,
            price: Number(transaction.amount),
            currency: transaction.currency as Currency,
            currencyRate: undefined,
            vatType,
          })),
        );
      }

      // With no open document left, a charge the owner already invoiced (the invoice closes once a
      // receipt settles part of it) needs a receipt for the rest, not a second invoice
      const type =
        greenInvoiceDocuments.length === 0 &&
        transactions.length > 0 &&
        hasOwnInvoice(documents, charge.owner_id)
          ? DocumentType.Receipt
          : getTypeFromDocumentsAndTransactions(
              greenInvoiceDocuments.map(doc => ({
                type: normalizeGreenInvoiceDocumentType(doc.type),
              })),
              transactions,
            );

      // A receipt for a later payment settles an invoice an earlier receipt already closed: it
      // names that invoice and links to it, as the first receipt did
      const settledInvoices =
        greenInvoiceDocuments.length === 0 && type === DocumentType.Receipt
          ? getSettledOwnInvoices(documents, issuedDocuments, charge.owner_id)
          : [];

      const linkedDocsAttributes = getLinkedDocumentsAttributes(
        settledInvoices.length
          ? settledInvoices.flatMap(({ issued }) => (issued ? [issued] : []))
          : openIssuedDocuments,
        type === DocumentType.CreditInvoice,
      );

      let remarks = charge.user_description;
      if (settledInvoices.length) {
        remarks = `${getDocumentNameFromType(type)} for ${settledInvoices.map(({ document }) => `${getDocumentNameFromType(DocumentType.Invoice)} ${document.serial_number}`).join(', ')}`;
      } else if (greenInvoiceDocuments.length) {
        remarks = greenInvoiceDocuments.map(doc => doc.remarks).join(', ');
        switch (type) {
          case DocumentType.Receipt:
          case DocumentType.InvoiceReceipt:
            remarks = `${getDocumentNameFromType(type)} for ${greenInvoiceDocuments.map(doc => `${getDocumentNameFromGreenInvoiceType(doc.type)} ${doc.number}`).join(', ')}`;
            break;
        }
      } else if (client?.remark) {
        remarks = client.remark;
      }

      const documentDate = getDocumentDateOutOfTransactions(transactions);

      const transactionsCurrencies = Array.from(new Set(transactions.map(t => t.currency)));
      const transactionsCurrency =
        transactionsCurrencies.length === 1 ? transactionsCurrencies[0] : undefined;

      const draft: ResolversTypes['DocumentDraft'] = {
        remarks,
        // description: ____,
        // footer: ____,
        type,
        date: documentDate,
        dueDate: endOfTimelessMonth(todayTimelessDate()),
        language: 'ENGLISH',
        currency: (transactionsCurrency ||
          documentsCurrency ||
          defaultCryptoConversionFiatCurrency) as Currency,
        vatType,
        rounding: false,
        signed: true,
        client,
        income,
        payment,
        // linkedPaymentId: ____,
        // maxPayments: _____,
        // discount: _____,
        ...linkedDocsAttributes,
      };
      return draft;
    },
    newDocumentDraftByDocument: async (_, { documentId, type: requestedType }, { injector }) => {
      if (!documentId) {
        throw new GraphQLError('Document ID is required to fetch document draft');
      }

      const document = await injector
        .get(DocumentsProvider)
        .getDocumentsByIdLoader.load(documentId);

      if (!document) {
        throw new GraphQLError(`Document with ID "${documentId}" not found`);
      }

      const {
        defaultCryptoConversionFiatCurrency,
        financialAccounts: { swiftBusinessId },
        locality,
      } = await injector.get(AdminContextProvider).getVerifiedAdminContext();

      const chargePromise = document.charge_id
        ? injector.get(ChargesProvider).getChargeByIdLoader.load(document.charge_id)
        : Promise.resolve(undefined);
      const bankTransactionsPromise = document.charge_id
        ? injector.get(TransactionsProvider).transactionsByChargeIDLoader.load(document.charge_id)
        : Promise.resolve([]);
      const mainBusinessIdPromise = document.charge_id
        ? getChargeBusinesses(document.charge_id, injector).then(res => res.mainBusinessId)
        : Promise.resolve(undefined);

      const chargeDocumentsPromise = document.charge_id
        ? injector.get(DocumentsProvider).getDocumentsByChargeIdLoader.load(document.charge_id)
        : Promise.resolve([]);

      const [charge, bankTransactions, mainBusinessId, chargeDocuments] = await Promise.all([
        chargePromise,
        bankTransactionsPromise,
        mainBusinessIdPromise,
        chargeDocumentsPromise,
      ]);

      if (!charge) {
        throw new GraphQLError(`Charge with ID "${document.charge_id}" not found`);
      }

      // A payment an earlier receipt covers is not receipted again: the draft is for the rest
      const transactions = getPaymentsAwaitingReceipt(
        filterAndHandleSwiftTransactions(bankTransactions, swiftBusinessId),
        bankTransactions,
        chargeDocuments,
        charge.owner_id,
      );

      const clientPromise = mainBusinessId
        ? injector.get(ClientsProvider).getClientByIdLoader.load(mainBusinessId)
        : Promise.resolve(undefined);

      const issuedDocumentPromise = injector
        .get(IssuedDocumentsProvider)
        .getIssuedDocumentsByIdLoader.load(document.id);

      const vatTypePromise = deduceVatTypeFromBusiness(injector, locality, mainBusinessId);

      const [client, issuedDocument, vatType] = await Promise.all([
        clientPromise,
        issuedDocumentPromise,
        vatTypePromise,
      ]);

      if (!issuedDocument) {
        throw new GraphQLError(
          `Document with ID "${document.id}" doesn't seem like a document we issued`,
        );
      }

      const { type, isCancellation } = getDraftTypeOutOfIssuedDocument({
        documentId: document.id,
        documentType: normalizeDocumentType(document.type),
        status: issuedDocument.status,
        requestedType,
      });

      const greenInvoiceDocumentPromise: Promise<_DOLLAR_defs_Document | null> = injector
        .get(GreenInvoiceClientProvider)
        .documentLoader.load(issuedDocument.external_id)
        .then(res => {
          if (!res) {
            console.error(
              'Failed to fetch document from Green Invoice',
              issuedDocument.external_id,
            );
            return null;
          }
          return res;
        });

      // A credit invoice undoes the document, not its payment: the charge's transactions are the
      // payment the original already receipted, so the credit invoice doesn't carry them again
      const paymentPromise = isCancellation
        ? Promise.resolve(undefined)
        : getPaymentsFromTransactions(injector, transactions);

      const greenInvoiceClientId = parseStoredClientIntegrations(
        client?.integrations ?? {},
      ).greenInvoiceId;
      if (!greenInvoiceClientId) {
        throw new GraphQLError(
          `Green invoice integration missing for business ID="${mainBusinessId}"`,
        );
      }

      const [greenInvoiceDocument, payment, { documentsCurrency }] = await Promise.all([
        greenInvoiceDocumentPromise,
        paymentPromise,
        getChargeDocumentsMeta(charge.id, injector),
      ]);

      if (!greenInvoiceDocument) {
        throw new GraphQLError(
          `Document with ID "${document.id}" doesn't have a Green Invoice matching document`,
        );
      }

      const income = getIncomeRecordsFromDocuments([greenInvoiceDocument]);

      const linkedDocsAttributes = getLinkedDocumentsAttributes([issuedDocument], isCancellation);

      let remarks = greenInvoiceDocument.remarks;
      switch (type) {
        case DocumentType.Receipt:
        case DocumentType.InvoiceReceipt:
        case DocumentType.CreditInvoice:
          remarks = `${getDocumentNameFromType(type)} for ${getDocumentNameFromGreenInvoiceType(greenInvoiceDocument.type)} ${greenInvoiceDocument.number}`;
          break;
      }

      if (!remarks && client?.remark) {
        remarks = client.remark;
      }

      // A credit invoice belongs to the VAT period it is issued in, so it isn't backdated to the
      // original payment - with no date, Green Invoice dates it on issue
      const documentDate = isCancellation
        ? undefined
        : getDocumentDateOutOfTransactions(transactions);

      const draft: ResolversTypes['DocumentDraft'] = {
        remarks,
        // description: ____,
        // footer: ____,
        type,
        date: documentDate,
        dueDate: endOfTimelessMonth(todayTimelessDate()),
        language: 'ENGLISH',
        currency: (documentsCurrency || defaultCryptoConversionFiatCurrency) as Currency,
        vatType,
        rounding: false,
        signed: true,
        client,
        income,
        payment,
        // linkedPaymentId: ____,
        // maxPayments: _____,
        // discount: _____,
        ...linkedDocsAttributes,
      };
      return draft;
    },
    documentIssueChecks: async (_, { documents, sendEmail }, { injector }) => {
      const { ownerId } = await injector.get(AdminContextProvider).getVerifiedAdminContext();
      return Promise.all(
        documents.map(document => checkDocumentIssue(injector, ownerId, document, { sendEmail })),
      );
    },
    contractsBilling: async (_, { issueMonth }, { injector }) => {
      const { ownerId } = await injector.get(AdminContextProvider).getVerifiedAdminContext();
      const contracts = (
        await injector.get(ContractsProvider).getContractsByAdminBusinessIdLoader.load(ownerId)
      ).filter(contract => contract.is_active);
      const clientIds = [...new Set(contracts.map(contract => contract.client_id))];
      // Before the documents: one that was saved meanwhile is then among them
      const attempts = await injector
        .get(DocumentIssueAttemptsProvider)
        .getAttemptsByOwnerIdLoader.load(ownerId);
      const [documents, clients, businesses] = await Promise.all([
        Promise.all(
          clientIds.map(id =>
            injector.get(IssuedDocumentsProvider).getIssuedDocumentsByClientIdLoader.load(id),
          ),
        ),
        Promise.all(
          clientIds.map(id => injector.get(ClientsProvider).getClientByIdLoader.load(id)),
        ),
        Promise.all(
          clientIds.map(id => injector.get(BusinessesProvider).getBusinessByIdLoader.load(id)),
        ),
      ]);
      const integrations = new Map(
        clients.map(client => [client?.business_id, client?.integrations]),
      );
      const names = new Map(businesses.map(business => [business?.id, business?.name ?? '']));
      const nameOf = ({ client_id }: { client_id: string }) => names.get(client_id) ?? '';

      return {
        ownerId,
        issueMonth: startOfTimelessMonth(issueMonth),
        contracts: describeContractsBilling(
          contracts,
          documents.flat(),
          attempts,
          issueMonth,
          contract => contractIssueBlocker(contract, integrations.get(contract.client_id)) !== null,
        ).sort(
          (a, b) =>
            nameOf(a.contract).localeCompare(nameOf(b.contract)) ||
            a.contract.id.localeCompare(b.contract.id),
        ),
      };
    },
    periodicalDocumentDrafts: async (_, { issueMonth }, { injector }) => {
      const { locality } = await injector.get(AdminContextProvider).getVerifiedAdminContext();
      const openContracts = await injector.get(ContractsProvider).getAllOpenContracts();
      const monthlyBillingCycle: BillingCycle = 'MONTHLY';
      const monthlyContracts = openContracts.filter(
        contract => contract.billing_cycle.toLocaleUpperCase() === monthlyBillingCycle,
      );
      const drafts = await Promise.all(
        monthlyContracts.map(async contract =>
          convertContractToDraft(injector, contract, locality, issueMonth),
        ),
      );

      return drafts;
    },
    periodicalDocumentDraftsByContracts: async (_, { issueMonth, contractIds }, { injector }) => {
      const { locality } = await injector.get(AdminContextProvider).getVerifiedAdminContext();
      const contracts = await injector
        .get(ContractsProvider)
        .getContractsByIdLoader.loadMany(contractIds)
        .then(res => res.filter(c => !!c && !(c instanceof Error)) as IGetContractsByIdsResult[]);

      const drafts = await Promise.all(
        contracts.map(async contract =>
          convertContractToDraft(injector, contract, locality, issueMonth),
        ),
      );

      return drafts;
    },
    clientMonthlyChargeDraft: async (_, { clientId, issueMonth }, { injector }) => {
      const { locality } = await injector.get(AdminContextProvider).getVerifiedAdminContext();
      const clientContracts = await injector
        .get(ContractsProvider)
        .getContractsByClientIdLoader.load(clientId);
      const contracts = clientContracts.filter(clientContract => clientContract.is_active);

      if (contracts.length === 0) {
        throw new GraphQLError(`No active contracts found for client ID="${clientId}"`);
      }
      if (contracts.length > 1) {
        throw new GraphQLError(
          `Multiple active contracts found for client ID="${clientId}", cannot deduce which one to use`,
        );
      }

      const contract = contracts[0];

      if (!contract) {
        throw new GraphQLError(`Contract not found for client ID="${clientId}"`);
      }

      // The same draft the monthly batch makes of this contract
      return convertContractToDraft(injector, contract, locality, issueMonth);
    },
  },
  Mutation: {
    issueGreenInvoiceDocuments: async (_, { generateDocumentsInfo }, { injector }) => {
      const { ownerId } = await injector.get(AdminContextProvider).getVerifiedAdminContext();
      const limit = createConcurrencyLimit(DOCUMENTS_ISSUED_AT_ONCE);
      let isAnswering = true;
      let unconfirmedCount = 0;

      const failures = await Promise.all(
        generateDocumentsInfo.map(input =>
          limit(async () => {
            try {
              if (!isAnswering) {
                // One document that may or may not be out is enough to sort out
                throw new GraphQLError('Not sent, as Green Invoice is not answering');
              }
              await issueOnce(injector, ownerId, { input, sendEmail: true });
              return null;
            } catch (error) {
              isAnswering &&= !isUnanswered(error);
              unconfirmedCount += isUnconfirmed(error) ? 1 : 0;
              const { message } = errorSimplifier('Error issuing document', error);
              return `${input.client?.name ?? input.client?.id}: ${message}`;
            }
          }),
        ),
      );

      return {
        success: true,
        errors: failures.filter(failure => failure !== null),
        unconfirmedCount,
      };
    },
    issueGreenInvoiceDocument: async (
      _,
      { input, emailContent, attachment, chargeId, sendEmail },
      { injector },
    ) => {
      const { ownerId } = await injector.get(AdminContextProvider).getVerifiedAdminContext();
      try {
        const document = await issueOnce(injector, ownerId, {
          input,
          emailContent,
          attachment,
          chargeId,
          sendEmail: sendEmail ?? false,
        });
        const charge =
          document.charge_id &&
          (await injector.get(ChargesProvider).getChargeByIdLoader.load(document.charge_id));
        if (!charge) {
          throw new GraphQLError('The document was issued, but its charge was not found');
        }
        return charge;
      } catch (error) {
        throw errorSimplifier('Error issuing document', error);
      }
    },
    checkUnconfirmedDocuments: async (_, __, { injector }) => {
      const { ownerId } = await injector.get(AdminContextProvider).getVerifiedAdminContext();
      const results = await settleAttempts(injector, ownerId);
      return {
        saved: results.flatMap(({ settled }) =>
          settled.status === 'SAVED' ? [settled.document] : [],
        ),
        notIssuedCount: results.filter(({ settled }) => settled.status === 'NOT_ISSUED').length,
        unconfirmed: results.flatMap(({ attempt: { input }, settled }) =>
          settled.status === 'UNKNOWN'
            ? [`${input.client?.name ?? input.client?.id}: ${settled.reason}`]
            : [],
        ),
      };
    },
    previewDocument: async (_, { input: initialInput }, { injector }) => {
      validateDocumentLinkType(initialInput);
      try {
        const input = await convertDocumentInputIntoGreenInvoiceInput(initialInput, injector);
        const document = await injector
          .get(GreenInvoiceClientProvider)
          .previewDocuments({ input })
          .catch(e => {
            if (e instanceof GraphQLError) {
              const response = e.extensions?.response as {
                status?: number;
                body?: { errorMessage?: string };
              };
              if (response && response.status === 400 && response.body?.errorMessage) {
                throw new GraphQLError(
                  `Failed to generate document preview, Green Invoice returned: ${response.body!.errorMessage}`,
                );
              }
            }
            throw e;
          });

        if (!document) {
          throw new GraphQLError('Failed to generate document preview');
        }

        if ('errorMessage' in document) {
          console.error('Failed to generate document preview', document);
          throw new GraphQLError(
            `Failed to generate document preview, Green Invoice returned: ${document.errorMessage}`,
          );
        }

        if ('file' in document && document.file) {
          return document.file;
        }

        console.error('Document preview does not contain a file', document);
        throw new GraphQLError('Document preview does not contain a file');
      } catch (e) {
        throw errorSimplifier('Error generating document preview', e);
      }
    },
  },
  ContractsBilling: {
    id: ({ ownerId, issueMonth }) => `${ownerId}:${issueMonth}`,
    issueMonth: ({ issueMonth }) => issueMonth,
    documentsDate: ({ issueMonth }) => addMonthsToTimelessDate(issueMonth, 1),
    outstandingCount: ({ contracts }) =>
      contracts.filter(({ status }) => NOT_BILLED.has(status)).length,
    dueCount: ({ contracts }) => contracts.filter(({ status }) => status !== 'NOT_DUE').length,
    contracts: ({ contracts }) => contracts,
  },
  ContractBilling: {
    id: ({ contract, issueMonth }) => `${contract.id}:${issueMonth}`,
    contract: ({ contract }) => contract,
    status: ({ status }) => status,
    documents: ({ documents }) => documents,
    draft: async ({ contract, issueMonth }, _, { injector }) => {
      const client = await injector
        .get(ClientsProvider)
        .getClientByIdLoader.load(contract.client_id);
      if (contractIssueBlocker(contract, client?.integrations)) {
        return null;
      }
      const { locality } = await injector.get(AdminContextProvider).getVerifiedAdminContext();
      return convertContractToDraft(injector, contract, locality, issueMonth);
    },
  },
  Client: {
    defaultDocumentVatType: async (client, _, { injector }) => {
      const { locality } = await injector.get(AdminContextProvider).getVerifiedAdminContext();
      return deduceVatTypeFromBusiness(injector, locality, client.business_id);
    },
  },
  ChargeMetadata: {
    paymentsAwaitingReceipt: async (DbCharge, _, { injector }) => {
      const [
        {
          financialAccounts: { swiftBusinessId },
        },
        transactions,
        documents,
      ] = await Promise.all([
        injector.get(AdminContextProvider).getVerifiedAdminContext(),
        injector.get(TransactionsProvider).transactionsByChargeIDLoader.load(DbCharge.id),
        injector.get(DocumentsProvider).getDocumentsByChargeIdLoader.load(DbCharge.id),
      ]);

      // Income charges only, judged as the charges list judges them: by the transactions total
      const total = transactions.reduce((sum, transaction) => sum + Number(transaction.amount), 0);
      if (total <= 0) {
        return [];
      }

      let incomeTransactions: typeof transactions;
      try {
        incomeTransactions = filterAndHandleSwiftTransactions(transactions, swiftBusinessId);
      } catch {
        // SWIFT fees that cannot be paired with their payments: go by the payments as they are
        incomeTransactions = transactions.filter(
          transaction => !transaction.is_fee && Number(transaction.amount) > 0,
        );
      }

      return getPaymentsAwaitingReceipt(
        incomeTransactions,
        transactions,
        documents,
        DbCharge.owner_id,
      ).map(transaction => transaction.id);
    },
  },
};
