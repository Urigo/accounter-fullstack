import { GraphQLError, type GraphQLResolveInfo } from 'graphql';
import { type Injector } from 'graphql-modules';
import { Repeater } from 'graphql-yoga';
import type { Resolvers, ResolversTypes } from '../../../__generated__/types.js';
import { getLogger, serializeError } from '../../../observability/log.js';
import { EMPTY_UUID } from '../../../shared/constants.js';
import type { Currency } from '../../../shared/enums.js';
import { compareTimelessDates, formatFinancialAmount } from '../../../shared/helpers/index.js';
import { degradeChargesAccountantApproval } from '../../accountant-approval/helpers/degrade-charges.helper.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { getActingUserId } from '../../auth/helpers/acting-user.helper.js';
import { ScopeProvider } from '../../auth/providers/scope.provider.js';
import {
  getChargeBusinesses,
  getChargeDocumentsMeta,
  getChargeTransactionsMeta,
} from '../../charges/helpers/common.helper.js';
import { fetchAllFilteredCharges } from '../../charges/helpers/filtered-charges.helper.js';
import { ChargesProvider } from '../../charges/providers/charges.provider.js';
import type { IGetChargesByIdsResult } from '../../charges/types.js';
import { ExchangeProvider } from '../../exchange-rates/providers/exchange.provider.js';
import { FinancialEntitiesProvider } from '../../financial-entities/providers/financial-entities.provider.js';
import { salaryChargesByMonth } from '../../payroll/helpers/charge-payroll.helper.js';
import {
  getChargeLedgerContext,
  otherBusinessLedgerMessage,
} from '../helpers/charge-business.helper.js';
import {
  EXCHANGE_RATE_GAP_THRESHOLD,
  invoicePaymentConversion,
  rateGap,
  type ExchangeRateGapProto,
} from '../helpers/exchange-rate-gap.helper.js';
import {
  generateChargeLedger,
  ledgerGenerationByCharge,
} from '../helpers/ledger-by-charge-type.helper.js';
import {
  checkLedgerLockReadiness,
  type LedgerLockBlockerReason,
} from '../helpers/ledger-lock-readiness.helper.js';
import { reconcileLedgerWithLock } from '../helpers/ledger-lock-reconcile.helper.js';
import { getLedgerValidationFromAnyDate, isChargeLocked } from '../helpers/ledger-lock.js';
import {
  convertLedgerRecordToInput,
  ledgerRecordsGenerationFullMatchComparison,
  ledgerRecordsGenerationPartialMatchComparison,
} from '../helpers/ledgrer-storage.helper.js';
import { getMissingFinancialAccountTaxCategories } from '../helpers/missing-account-tax-categories.helper.js';
import { LedgerProvider } from '../providers/ledger.provider.js';
import type {
  IGetLedgerRecordsByChargesIdsResult,
  IInsertLedgerRecordsParams,
  LedgerModule,
} from '../types.js';
import { commonChargeLedgerResolver } from './common.resolver.js';

const { error: logError } = getLogger(import.meta.url);

// Resolve a ledger record's local currency from its OWNING business, so
// multi-business reads format each record in the right currency. Falls back to
// the request's primary business when the per-business preference is missing.
async function recordLocalCurrency(
  injector: Injector,
  ownerId: string | null | undefined,
): Promise<Currency> {
  if (ownerId) {
    const currency = await injector
      .get(ScopeProvider)
      .getBusinessPreference(ownerId, 'defaultLocalCurrency');
    if (currency) {
      return currency;
    }
  }
  const { defaultLocalCurrency } = await injector
    .get(AdminContextProvider)
    .getVerifiedAdminContext();
  return defaultLocalCurrency;
}

// The main documents and main transactions of a charge: what the invoice/payment
// currency-diff handling compares, both to ask for the switch and, once it is on,
// to measure the rate the payment was made at.
function getInvoicePaymentMeta(charge: IGetChargesByIdsResult, injector: Injector) {
  return Promise.all([
    getChargeDocumentsMeta(charge, injector),
    getChargeTransactionsMeta(charge, injector),
  ]);
}

// When the main financial document (usually the invoice) and the main
// transaction settle in different currencies, the charge requires the dedicated
// invoice/payment currency-diff handling. If that flag is off, surface an error
// so the user knows to turn the "Invoice-Payment currency difference" switch on.
async function getInvoicePaymentCurrencyDiffErrors(
  charge: IGetChargesByIdsResult,
  injector: Injector,
): Promise<string[]> {
  if (charge.invoice_payment_currency_diff) {
    return [];
  }

  try {
    const [{ documentsCurrency }, { transactionsCurrency }] = await getInvoicePaymentMeta(
      charge,
      injector,
    );

    if (documentsCurrency && transactionsCurrency && documentsCurrency !== transactionsCurrency) {
      return [
        `Main document currency (${documentsCurrency}) differs from main transaction currency (${transactionsCurrency}). Turn on the "Invoice-Payment currency difference" switch for this charge.`,
      ];
    }

    return [];
  } catch (err) {
    // This check is display-only; a loader/DB failure here must not turn the
    // whole validation into an error. Log and fall back to no extra errors.
    console.error(
      `Failed to evaluate invoice/payment currency-diff for charge ID="${charge.id}"`,
      err,
    );
    return [];
  }
}

// Once the "Invoice-Payment currency difference" switch is on, the rate the main
// transactions paid the main documents at, against the official rate of the
// payment's date. A charge with the switch off has none: a foreign-currency charge
// paid in its own currency only has the exchange-rate record that revalues it
// between its dates, and that is not a conversion.
async function getInvoicePaymentRateGaps(
  charge: IGetChargesByIdsResult,
  injector: Injector,
): Promise<ExchangeRateGapProto[]> {
  if (!charge.invoice_payment_currency_diff) {
    return [];
  }

  try {
    const [documents, transactions] = await getInvoicePaymentMeta(charge, injector);
    const conversion = invoicePaymentConversion(charge, documents, transactions);
    if (!conversion) {
      return [];
    }
    const { mainBusinessId } = await getChargeBusinesses(charge, injector);
    if (!mainBusinessId) {
      // the ledger balances the currencies against the main business only
      return [];
    }
    const officialRate = await injector
      .get(ExchangeProvider)
      .getExchangeRates(conversion.from, conversion.to, conversion.date);
    if (!officialRate) {
      return [];
    }
    const appliedRate = conversion.toAmount / conversion.fromAmount;
    const gap = rateGap(appliedRate, officialRate);
    return [
      {
        ...conversion,
        entityId: mainBusinessId,
        appliedRate,
        officialRate,
        gapPercent: gap * 100,
        exceedsThreshold: Math.abs(gap) > EXCHANGE_RATE_GAP_THRESHOLD,
        thresholdPercent: EXCHANGE_RATE_GAP_THRESHOLD * 100,
      },
    ];
  } catch (err) {
    // display-only: a missing rate must not fail the ledger
    console.error(`Failed to get the invoice/payment rate gap for charge ID="${charge.id}"`, err);
    return [];
  }
}

// Reject an inverted date range before it reaches the DB — an inverted range
// silently returns zero rows, which reads as "no ledger records" rather than as
// the caller error it is.
function assertLedgerDateRange(
  label: string,
  from: string | null | undefined,
  to: string | null | undefined,
): void {
  if (from && to && from > to) {
    throw new GraphQLError(`${label} "from" date must be before or equal to the "to" date`);
  }
}

// Max charges regenerated in parallel by `regenerateLedgerRecords`. Keeps large
// batch selections from saturating the DB connection pool.
const REGENERATE_LEDGER_CONCURRENCY = 5;

/** The most blocking charges a refused or overridden lock names, in its error and its audit entry. */
const MAX_REPORTED_BLOCKERS = 200;

// Regenerate the ledger records for a single charge. Any failure (charge not
// found, locked, or a generation/storage error) is returned as a `CommonError`
// rather than thrown, so a batched call never aborts the remaining charges.
async function regenerateSingleChargeLedgerRecords(
  chargeId: string,
  context: GraphQLModules.ModuleContext,
  info: GraphQLResolveInfo,
): Promise<ResolversTypes['GeneratedLedgerRecords']> {
  const { injector } = context;
  try {
    const { ownerId } = await injector.get(AdminContextProvider).getVerifiedAdminContext();
    const charge = await injector.get(ChargesProvider).getChargeByIdLoader.load(chargeId);
    if (!charge) {
      return {
        __typename: 'CommonError',
        message: `Charge with id ${chargeId} not found`,
      };
    }
    const { canGenerate } = await getChargeLedgerContext(charge, injector);
    if (!canGenerate) {
      return {
        __typename: 'CommonError',
        message: otherBusinessLedgerMessage(chargeId),
      };
    }

    // Generated without storing, and with no regard to the ledger lock: the comparison below
    // reconciles it with the lock and stores what is missing, under the charge's lock.
    const generated = await generateChargeLedger(
      charge,
      { insertLedgerRecordsIfNotExists: false, storedByCaller: true },
      context,
      info,
    );
    if (!generated || 'message' in generated) {
      const message = generated?.message ?? 'generation error';
      throw new Error(message);
    }

    const records = generated.records as IGetLedgerRecordsByChargesIdsResult[];
    const ledgerProvider = injector.get(LedgerProvider);

    // Compared and written in one transaction, under the charge's lock: two regenerations of one
    // charge at once (or one beside a first read that stores the ledger) would otherwise both
    // compare against the same stored records and both write.
    const outcome = await injector
      .get(TenantAwareDBClient)
      .transaction(async client => {
        // The lock date as stored now, held until this write commits: the one read when the request
        // began may be minutes old in a batch, and the year may have been locked since.
        const ledgerLock = await injector.get(AdminContextProvider).getLedgerLockForWrite(client);
        const storageLedgerRecords = await ledgerProvider.lockChargeLedger(chargeId, client);
        if (!storageLedgerRecords) {
          throw new GraphQLError(`Charge with id ${chargeId} not found`);
        }

        // Frozen records (flagged, or dated on or before the lock date) stay as they are. What the
        // generation changes about them is the target of the records that can still change:
        // reversals and re-postings dated after the lock.
        const { openRecords, target } = reconcileLedgerWithLock(
          storageLedgerRecords,
          records,
          ledgerLock,
        );
        const fullMatching = ledgerRecordsGenerationFullMatchComparison(openRecords, target);
        if (fullMatching.isFullyMatched) {
          return { changed: false, records: storageLedgerRecords };
        }

        const { toUpdate, toRemove } = ledgerRecordsGenerationPartialMatchComparison(
          fullMatching.unmatchedStorageRecords,
          fullMatching.unmatchedNewRecords,
        );

        // A changed record is replaced: its stored version is deleted and the new one inserted.
        const deletedIds = new Set([
          ...toUpdate.filter(record => record.id !== EMPTY_UUID).map(record => record.id),
          ...toRemove.map(record => record.id),
        ]);
        await ledgerProvider.deleteLedgerRecordsOnClient(
          openRecords.filter(record => deletedIds.has(record.id)),
          client,
        );
        await ledgerProvider.insertLedgerRecords(
          {
            ledgerRecords: toUpdate.map(record => ({
              ...(convertLedgerRecordToInput(
                record,
                ownerId,
              ) as IInsertLedgerRecordsParams['ledgerRecords'][number]),
              chargeId,
            })),
          },
          client,
        );
        return { changed: true, records: toUpdate };
      })
      .catch(error => {
        // A GraphQLError (a record locked by the ledger lock, a charge that is gone) is meant for the
        // caller. Anything else is a storage failure: logged here, and answered with a generic message
        // so database details (constraint and column names) stay out of the response.
        if (error instanceof GraphQLError) {
          throw error;
        }
        logError('Failed to store regenerated ledger records', {
          chargeId,
          error: serializeError(error),
        });
        throw new Error(`Failed to update ledger records for charge ID="${chargeId}"`);
      });

    if (!outcome.changed) {
      return {
        records: outcome.records,
        charge,
        balance: generated.balance,
        errors: generated.errors,
      };
    }

    // The writes cleared the record cache before they committed: a read in between may have cached
    // the records as they were.
    ledgerProvider.clearCache();

    const degradedCharges = await degradeChargesAccountantApproval(injector, [chargeId]);

    // Respond with the charge's records as stored now. `outcome.records` holds only the changed ones,
    // with the id of the stored record each replaced (deleted above) or an all-zero id, so a client
    // that updates its records by id from this result would point at rows that no longer exist.
    const storedRecords = await ledgerProvider.getLedgerRecordsByChargesIdLoader.load(chargeId);

    return {
      records: [...storedRecords].sort((a, b) => (a.invoice_date < b.invoice_date ? 1 : -1)),
      charge: degradedCharges.get(chargeId) ?? charge,
      balance: generated.balance,
      errors: generated.errors,
    };
  } catch (e) {
    return {
      __typename: 'CommonError',
      message: `Failed to generate ledger records for charge ID="${chargeId}"\n${e}`,
    };
  }
}

/**
 * What a ledger record shows, which a stored record (`LedgerRecord`) and one that generating the
 * ledger again would write (`ProposedLedgerRecord`) resolve alike: both are the same row shape.
 */
const ledgerRecordValueResolvers = {
  debitAmount1: DbLedgerRecord =>
    DbLedgerRecord.debit_foreign_amount1 == null
      ? null
      : formatFinancialAmount(DbLedgerRecord.debit_foreign_amount1, DbLedgerRecord.currency),
  debitAmount2: DbLedgerRecord =>
    DbLedgerRecord.debit_foreign_amount2 == null
      ? null
      : formatFinancialAmount(DbLedgerRecord.debit_foreign_amount2, DbLedgerRecord.currency),
  creditAmount1: DbLedgerRecord =>
    DbLedgerRecord.credit_foreign_amount1 == null
      ? null
      : formatFinancialAmount(DbLedgerRecord.credit_foreign_amount1, DbLedgerRecord.currency),
  creditAmount2: DbLedgerRecord =>
    DbLedgerRecord.credit_foreign_amount2 == null
      ? null
      : formatFinancialAmount(DbLedgerRecord.credit_foreign_amount2, DbLedgerRecord.currency),
  localCurrencyDebitAmount1: async (DbLedgerRecord, _, { injector }) => {
    const defaultLocalCurrency = await recordLocalCurrency(injector, DbLedgerRecord.owner_id);
    return formatFinancialAmount(DbLedgerRecord.debit_local_amount1, defaultLocalCurrency);
  },
  localCurrencyDebitAmount2: async (DbLedgerRecord, _, { injector }) => {
    const defaultLocalCurrency = await recordLocalCurrency(injector, DbLedgerRecord.owner_id);
    return DbLedgerRecord.debit_local_amount2 == null
      ? null
      : formatFinancialAmount(DbLedgerRecord.debit_local_amount2, defaultLocalCurrency);
  },
  localCurrencyCreditAmount1: async (DbLedgerRecord, _, { injector }) => {
    const defaultLocalCurrency = await recordLocalCurrency(injector, DbLedgerRecord.owner_id);
    return formatFinancialAmount(DbLedgerRecord.credit_local_amount1, defaultLocalCurrency);
  },
  localCurrencyCreditAmount2: async (DbLedgerRecord, _, { injector }) => {
    const defaultLocalCurrency = await recordLocalCurrency(injector, DbLedgerRecord.owner_id);
    return DbLedgerRecord.credit_local_amount2 == null
      ? null
      : formatFinancialAmount(DbLedgerRecord.credit_local_amount2, defaultLocalCurrency);
  },
  invoiceDate: DbLedgerRecord => DbLedgerRecord.invoice_date,
  valueDate: DbLedgerRecord => DbLedgerRecord.value_date,
  description: DbLedgerRecord => DbLedgerRecord.description ?? null,
  reference: DbLedgerRecord => DbLedgerRecord.reference1 ?? null,
} satisfies Partial<LedgerModule.LedgerRecordResolvers>;

export const ledgerResolvers: LedgerModule.Resolvers & Pick<Resolvers, 'GeneratedLedgerRecords'> = {
  Query: {
    chargesWithLedgerChanges: async (_, { filters, limit }, context, info) => {
      const { injector } = context;
      const { ledgerLock } = await injector.get(AdminContextProvider).getVerifiedAdminContext();

      // The same filter set as the charge lists, so a filter the screen offers (charge types,
      // exclusions, free text, ...) is never silently ignored here.
      const charges = await fetchAllFilteredCharges(injector, {
        filters: {
          ...filters,
          // The ledger lock bounds `fromAnyDate`, not `fromDate`: see the helper.
          fromAnyDate: getLedgerValidationFromAnyDate(ledgerLock, filters?.fromAnyDate),
        },
      });

      const limitedCharges = limit ? charges.slice(0, limit) : charges;

      return new Repeater<ResolversTypes['ChargesWithLedgerChangesResult']>(async (push, stop) => {
        push({ progress: 20 });
        let handledCharges: number = 0;

        function calculateProgress() {
          return ((handledCharges * 100) / limitedCharges.length) * 0.8 + 20;
        }

        await Promise.all(
          limitedCharges.map(async charge => {
            try {
              const generatedRecordsPromise = ledgerGenerationByCharge(
                charge,
                { insertLedgerRecordsIfNotExists: false },
                context,
                info,
              );
              const storageRecordsPromise = injector
                .get(LedgerProvider)
                .getLedgerRecordsByChargesIdLoader.load(charge.id);

              const [generatedRecords, storageRecords] = await Promise.all([
                generatedRecordsPromise,
                storageRecordsPromise,
              ]);

              if (!generatedRecords || 'message' in generatedRecords) {
                handledCharges++;
                push({ progress: calculateProgress(), charge });
                return;
              }

              const newRecords = generatedRecords.records as IGetLedgerRecordsByChargesIdsResult[];

              const fullMatching = ledgerRecordsGenerationFullMatchComparison(
                storageRecords,
                newRecords,
              );

              if (fullMatching.isFullyMatched) {
                handledCharges++;
                if (handledCharges % 50 === 0 || handledCharges === limitedCharges.length) {
                  push({ progress: calculateProgress() });
                }
                return;
              }

              handledCharges++;
              push({ progress: calculateProgress(), charge });
            } catch (err) {
              console.error(err);
              handledCharges++;
              push({ progress: calculateProgress(), charge });
            }
          }),
        );
        push({ progress: 100 });
        stop();
      }) as unknown as Promise<readonly ResolversTypes['ChargesWithLedgerChangesResult'][]>;
    },
    ledgerLockReadiness: async (_, { date }, context, info) => {
      const { ownerId } = await context.injector
        .get(AdminContextProvider)
        .getVerifiedAdminContext();
      const readiness = await checkLedgerLockReadiness(date, context, info);
      return {
        ...readiness,
        id: `ledger-lock-readiness-${ownerId}-${date}`,
        canLock: readiness.blockers.length === 0,
        blockers: readiness.blockers.map(blocker => ({
          ...blocker,
          id: `ledger-lock-blocker-${date}-${blocker.charge.id}`,
        })),
      };
    },
    ledgerRecordsByDates: async (_, { fromDate, toDate }, { injector }) => {
      if (fromDate > toDate) {
        throw new GraphQLError('fromDate must be before or equal to toDate');
      }
      const { ownerId } = await injector.get(AdminContextProvider).getVerifiedAdminContext();
      return await injector
        .get(LedgerProvider)
        .getLedgerRecordsByDates({
          fromDate,
          toDate,
          ownerId,
        })
        .then(records =>
          records.sort((a, b) => compareTimelessDates(a.invoice_date, b.invoice_date)),
        )
        .catch(error => {
          console.error('Failed to fetch ledger records:', error);
          throw new GraphQLError('Failed to fetch ledger records');
        });
    },
    ledgerRecordsByFinancialEntity: async (_, { financialEntityId }, { injector }) => {
      return await injector
        .get(LedgerProvider)
        .getLedgerRecordsByFinancialEntityIdLoader.load(financialEntityId);
    },
    ledgerRecordsByFilters: async (_, { filters }, { injector }) => {
      assertLedgerDateRange('invoice', filters?.fromInvoiceDate, filters?.toInvoiceDate);
      assertLedgerDateRange('value', filters?.fromValueDate, filters?.toValueDate);
      assertLedgerDateRange('any', filters?.fromAnyDate, filters?.toAnyDate);

      return await injector
        .get(LedgerProvider)
        .getLedgerRecordsByFilters({
          fromInvoiceDate: filters?.fromInvoiceDate,
          toInvoiceDate: filters?.toInvoiceDate,
          fromValueDate: filters?.fromValueDate,
          toValueDate: filters?.toValueDate,
          fromAnyDate: filters?.fromAnyDate,
          toAnyDate: filters?.toAnyDate,
          financialEntityIds: filters?.financialEntityIds,
          financialEntityAccounts: filters?.financialEntityAccounts,
          ownerIds: filters?.ownerIds,
          chargeIds: filters?.chargeIds,
          limit: filters?.limit,
          newestFirst: filters?.newestFirst,
        })
        .catch(error => {
          console.error('Failed to fetch ledger records by filters:', error);
          throw new GraphQLError('Failed to fetch ledger records');
        });
    },
  },
  Mutation: {
    regenerateLedgerRecords: async (_, { chargeIds }, context, info) => {
      // Regenerate each charge independently so a single failure surfaces as a
      // per-charge `CommonError` instead of aborting the whole batch. The single
      // regenerate button calls this with a one-element array.
      //
      // Process in bounded-concurrency chunks (rather than one big `Promise.all`)
      // so a large selection doesn't fan out every charge's loader/insert/delete
      // work at once and exhaust DB connections. Order of results is preserved.
      //
      // The salary charges that can get the payroll of their month trade places among
      // themselves, so the oldest month comes first, and each waits for the one before
      // it: a month's payroll is calculated from the months before it.
      const salariesByMonth = await salaryChargesByMonth(context.injector, chargeIds);
      const isSalaries = new Set(salariesByMonth);
      const order = chargeIds.map((_, place) =>
        isSalaries.has(place) ? salariesByMonth.shift()! : place,
      );

      const results = new Array<ResolversTypes['GeneratedLedgerRecords']>(chargeIds.length);
      const regenerate = async (place: number): Promise<void> => {
        results[place] = await regenerateSingleChargeLedgerRecords(chargeIds[place], context, info);
      };
      for (let i = 0; i < order.length; i += REGENERATE_LEDGER_CONCURRENCY) {
        let previousSalaries = Promise.resolve();
        await Promise.all(
          order.slice(i, i + REGENERATE_LEDGER_CONCURRENCY).map(place => {
            if (!isSalaries.has(place)) {
              return regenerate(place);
            }
            previousSalaries = previousSalaries.then(() => regenerate(place));
            return previousSalaries;
          }),
        );
      }
      return results;
    },
    lockLedgerRecords: async (_, { date, overrideReason }, context, info) => {
      const { injector } = context;
      const reason = overrideReason?.trim();

      // The check generates ledgers, which takes long and only reads: it runs before the lock's
      // transaction. The transaction then refuses if the lock date is no longer the one the check
      // was made against (`expectedFrom`), under the admin-context row lock.
      const readiness = await checkLedgerLockReadiness(date, context, info);
      const blockers = readiness.blockers;
      if (blockers.length > 0 && !reason) {
        const count = (wanted: LedgerLockBlockerReason) =>
          blockers.filter(blocker => blocker.reason === wanted).length;
        throw new GraphQLError(
          `The ledger cannot be locked until ${date}: ${blockers.length} charge(s) dated up to it are not ready (${count('NO_LEDGER')} with no ledger, ${count('STALE_LEDGER')} whose ledger differs from what the charge would generate now, ${count('GENERATION_FAILED')} whose ledger fails to generate, ${count('ESTIMATE')} year-end charge(s) still an estimate). Regenerate or fix them and lock again; the annual audit screen, step 8 (Lock Ledger), lists them. To lock anyway, give a written reason (overrideReason), which is logged.`,
          {
            extensions: {
              code: 'LEDGER_LOCK_BLOCKED',
              chargeIds: blockers.slice(0, MAX_REPORTED_BLOCKERS).map(({ charge }) => charge.id),
              blockersCount: blockers.length,
            },
          },
        );
      }

      await injector.get(AdminContextProvider).moveLedgerLock({
        action: 'LOCK',
        date,
        userId: await getActingUserId(injector),
        expectedFrom: readiness.currentLock,
        override:
          blockers.length > 0 && reason
            ? {
                reason,
                blockersCount: blockers.length,
                blockers: blockers
                  .slice(0, MAX_REPORTED_BLOCKERS)
                  .map(({ charge, reason: why }) => ({ chargeId: charge.id, reason: why })),
              }
            : undefined,
      });
      return true;
    },
    unlockLedger: async (_, { date, reason }, { injector }) => {
      await injector.get(AdminContextProvider).moveLedgerLock({
        action: 'UNLOCK',
        date,
        reason,
        userId: await getActingUserId(injector),
      });
      return true;
    },
  },
  ProposedLedgerRecord: {
    // A record that would be added has no stored record to replace; the generation marks it with
    // the all-zero id.
    replacesRecordId: DbLedgerRecord =>
      DbLedgerRecord.id === EMPTY_UUID ? null : DbLedgerRecord.id,
    ...ledgerRecordValueResolvers,
  },
  LedgerRecord: {
    id: DbLedgerRecord => DbLedgerRecord.id,
    ownerId: DbLedgerRecord => DbLedgerRecord.owner_id ?? null,
    chargeId: DbLedgerRecord => DbLedgerRecord.charge_id,
    ...ledgerRecordValueResolvers,
  },
  Ledger: {
    records: parent => parent.records,
    charge: parent => parent.charge,
    exchangeRateGaps: ({ charge }, _, { injector }) => getInvoicePaymentRateGaps(charge, injector),
    balance: async (parent, _, context, info) => {
      if (parent.balance) {
        return parent.balance;
      }
      // A stored ledger (`Charge.ledger`) carries no balance. Generating the charge's ledger works
      // one out with the rules of its charge type: which businesses may stay unbalanced. It is the
      // balance of the generated records, which are the stored ones unless the status is DIFF.
      const { canGenerate } = await getChargeLedgerContext(parent.charge, context.injector);
      if (!canGenerate) {
        return null;
      }
      const generated = await ledgerGenerationByCharge(
        parent.charge,
        { insertLedgerRecordsIfNotExists: false },
        context,
        info,
      );
      if (!generated || 'message' in generated) {
        return null;
      }
      return generated.balance;
    },
    validate: async ({ charge, records }, _, context, info) => {
      const { injector } = context;
      const { canGenerate } = await getChargeLedgerContext(charge, injector);
      if (!canGenerate) {
        return {
          isValid: false,
          differences: [],
          proposedRecords: [],
          matches: [],
          errors: [otherBusinessLedgerMessage(charge.id)],
          missingSecuritiesTaxCategories: [],
          missingAdminContextTaxCategories: [],
          missingFinancialAccountTaxCategories: [],
        };
      }
      const currencyDiffErrors = await getInvoicePaymentCurrencyDiffErrors(charge, injector);

      try {
        // A pure read: storing the first ledger is Charge.ledger(generateIfMissing:)'s job, done
        // before `records` was read, so the records compared here are the stored ones.
        const generated = await ledgerGenerationByCharge(
          charge,
          { insertLedgerRecordsIfNotExists: false },
          context,
          info,
        );
        if (!generated || 'message' in generated) {
          return {
            isValid: false,
            differences: [],
            proposedRecords: [],
            matches: [],
            errors: [...currencyDiffErrors],
            missingSecuritiesTaxCategories: [],
            missingAdminContextTaxCategories: [],
            missingFinancialAccountTaxCategories: [],
          };
        }

        const missingSecuritiesTaxCategories = generated.missingSecuritiesTaxCategories ?? [];
        const missingAdminContextTaxCategories = generated.missingAdminContextTaxCategories ?? [];
        const missingFinancialAccountTaxCategories = await getMissingFinancialAccountTaxCategories(
          injector,
          charge,
          generated.errors,
        );
        const newRecords = generated.records as IGetLedgerRecordsByChargesIdsResult[];

        const fullMatching = ledgerRecordsGenerationFullMatchComparison(records, newRecords);

        if (fullMatching.isFullyMatched) {
          return {
            isValid: currencyDiffErrors.length === 0,
            differences: [],
            proposedRecords: [],
            matches: Array.from(fullMatching.fullMatches.values()).filter(Boolean) as string[],
            errors: [...generated.errors, ...currencyDiffErrors],
            warnings: generated.warnings ?? [],
            missingSecuritiesTaxCategories,
            missingAdminContextTaxCategories,
            missingFinancialAccountTaxCategories,
            missingSecurityPrices: generated.missingSecurityPrices ?? null,
          };
        }

        const { toUpdate } = ledgerRecordsGenerationPartialMatchComparison(
          fullMatching.unmatchedStorageRecords,
          fullMatching.unmatchedNewRecords,
        );

        return {
          isValid:
            fullMatching.isFullyMatched &&
            generated.errors.length === 0 &&
            currencyDiffErrors.length === 0,
          differences: toUpdate,
          proposedRecords: toUpdate,
          matches: Array.from(fullMatching.fullMatches.values()).filter(Boolean) as string[],
          errors: [...generated.errors, ...currencyDiffErrors],
          warnings: generated.warnings ?? [],
          missingSecuritiesTaxCategories,
          missingAdminContextTaxCategories,
          missingFinancialAccountTaxCategories,
          missingSecurityPrices: generated.missingSecurityPrices ?? null,
        };
      } catch (err) {
        console.error(err);
        return {
          isValid: false,
          differences: [],
          proposedRecords: [],
          matches: [],
          errors: [...currencyDiffErrors],
          missingSecuritiesTaxCategories: [],
          missingAdminContextTaxCategories: [],
          missingFinancialAccountTaxCategories: [],
        };
      }
    },
  },
  ExchangeRateGap: {
    entity: (parent, _, { injector }) =>
      injector
        .get(FinancialEntitiesProvider)
        .getFinancialEntityByIdLoader.load(parent.entityId)
        .then(entity => {
          if (!entity) {
            throw new GraphQLError(`Financial entity ID="${parent.entityId}" not found`);
          }
          return entity;
        }),
  },
  LedgerBalanceUnbalancedEntity: {
    entity: (parent, _, { injector }) =>
      injector
        .get(FinancialEntitiesProvider)
        .getFinancialEntityByIdLoader.load(parent.entityId)
        .then(res => {
          if (!res) {
            throw new GraphQLError(`Financial entity with id ${parent.entityId} not found`);
          }
          return res;
        }),
    balance: parent => parent.balance,
  },
  CommonCharge: {
    ...commonChargeLedgerResolver,
  },
  FinancialCharge: {
    ...commonChargeLedgerResolver,
  },
  ConversionCharge: {
    ...commonChargeLedgerResolver,
  },
  SalaryCharge: {
    ...commonChargeLedgerResolver,
  },
  InternalTransferCharge: {
    ...commonChargeLedgerResolver,
  },
  DividendCharge: {
    ...commonChargeLedgerResolver,
  },
  BusinessTripCharge: {
    ...commonChargeLedgerResolver,
  },
  MonthlyVatCharge: {
    ...commonChargeLedgerResolver,
  },
  BankDepositCharge: {
    ...commonChargeLedgerResolver,
  },
  ForeignSecuritiesCharge: {
    ...commonChargeLedgerResolver,
  },
  CreditcardBankCharge: {
    ...commonChargeLedgerResolver,
  },
  GeneratedLedgerRecords: {
    __resolveType: (obj, _context, _info) => {
      if ('__typename' in obj && obj.__typename === 'CommonError') return 'CommonError';
      return 'Ledger';
    },
  },
  ChargeMetadata: {
    isLedgerLocked: async (DbCharge, _, { injector }) => {
      const { ledgerLock } = await getChargeLedgerContext(DbCharge, injector);
      return isChargeLocked(DbCharge, injector, ledgerLock);
    },
  },
};
