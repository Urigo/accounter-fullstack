import { GraphQLError, type GraphQLResolveInfo } from 'graphql';
import type { Injector } from 'graphql-modules';
import { maxTimelessDate } from '../../../shared/helpers/index.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import {
  getChargeDocumentsMeta,
  getChargeLedgerMeta,
  getChargeTransactionsMeta,
} from '../../charges/helpers/common.helper.js';
import { getChargeLedgerValidationStatus } from '../../charges/helpers/ledger-validation-status.helper.js';
import { ChargesProvider } from '../../charges/providers/charges.provider.js';
import type { IGetChargesByFiltersResult } from '../../charges/types.js';

// Max charges validated in parallel before locking the ledger. Keeps a lock from saturating the DB
// connection pool the same way `regenerateLedgerRecords` does.
const PRECONDITION_CONCURRENCY = 5;
const MAX_LISTED_CHARGE_IDS = 10;

type PendingCharge = {
  id: string;
  status: 'DIFF' | 'INVALID';
  storedLedgerCount: number;
};

async function getChargeMaxDate(
  charge: IGetChargesByFiltersResult,
  injector: Injector,
): Promise<TimelessDateString | null> {
  const [{ documentsMaxDate }, { transactionsMaxDebitDate, transactionsMaxEventDate }, ledgerMeta] =
    await Promise.all([
      getChargeDocumentsMeta(charge, injector),
      getChargeTransactionsMeta(charge, injector),
      getChargeLedgerMeta(charge, injector),
    ]);

  return maxTimelessDate(
    documentsMaxDate,
    transactionsMaxDebitDate,
    transactionsMaxEventDate,
    ledgerMeta.ledgerMaxInvoiceDate,
    ledgerMeta.ledgerMaxValueDate,
  );
}

/**
 * Whether a charge lies wholly in the already-locked period. A charge that starts before the
 * current lock but continues after it (`maxDate > lockDate`) is not wholly locked: it has
 * open-period entries the new lock would touch, so it is still validated.
 */
async function isChargeFullyLockedBefore(
  charge: IGetChargesByFiltersResult,
  injector: Injector,
  lockDate: TimelessDateString,
): Promise<boolean> {
  const maxDate = await getChargeMaxDate(charge, injector);
  return maxDate !== null && maxDate <= lockDate;
}

function formatChargeList(ids: string[]): string {
  const shown = ids.slice(0, MAX_LISTED_CHARGE_IDS);
  const rest = ids.length - shown.length;
  return `${shown.join(', ')}${rest > 0 ? ` and ${rest} more` : ''}`;
}

function buildPreconditionMessage(date: TimelessDateString, failures: PendingCharge[]): string {
  const withoutLedger = failures
    .filter(failure => failure.storedLedgerCount === 0)
    .map(failure => failure.id);
  const pendingChanges = failures
    .filter(failure => failure.storedLedgerCount > 0 && failure.status === 'DIFF')
    .map(failure => failure.id);
  const invalid = failures
    .filter(failure => failure.storedLedgerCount > 0 && failure.status === 'INVALID')
    .map(failure => failure.id);

  const details: string[] = [];
  if (withoutLedger.length > 0) {
    details.push(`no stored ledger: ${formatChargeList(withoutLedger)}`);
  }
  if (pendingChanges.length > 0) {
    details.push(`pending ledger changes: ${formatChargeList(pendingChanges)}`);
  }
  if (invalid.length > 0) {
    details.push(`invalid ledger: ${formatChargeList(invalid)}`);
  }

  return `Cannot lock the ledger up to ${date}: ${failures.length} charge(s) are not ready to be locked (${details.join('; ')}). Regenerate their ledger records and fix any validation errors before locking.`;
}

/**
 * Precondition for `lockLedgerRecords` (annual audit step 8): every owner charge that the new lock
 * would cover (a charge with any date on or before `date`, spanning the lock included) must have a
 * stored ledger that matches a fresh generation (`invalidLedger === VALID`). Charges wholly in the
 * period already locked by the current lock are skipped: they cannot change anymore. Any charge
 * still lacking a ledger or with pending/invalid changes refuses the lock with a clear GraphQLError.
 */
export async function assertChargesReadyToLock({
  date,
  ownerId,
  ledgerLock,
  context,
  info,
}: {
  date: TimelessDateString;
  ownerId: string;
  ledgerLock?: TimelessDateString | null;
  context: GraphQLModules.Context;
  info: GraphQLResolveInfo;
}): Promise<void> {
  const { injector } = context;
  const charges = await injector.get(ChargesProvider).getChargesByFilters({
    ownerIds: [ownerId],
    toAnyDate: date,
  });

  const chargesToValidate: IGetChargesByFiltersResult[] = [];
  for (const charge of charges) {
    if (ledgerLock && (await isChargeFullyLockedBefore(charge, injector, ledgerLock))) {
      continue;
    }
    chargesToValidate.push(charge);
  }

  const failures: PendingCharge[] = [];
  for (let i = 0; i < chargesToValidate.length; i += PRECONDITION_CONCURRENCY) {
    const chunk = chargesToValidate.slice(i, i + PRECONDITION_CONCURRENCY);
    const results = await Promise.all(
      chunk.map(async charge => ({
        charge,
        status: await getChargeLedgerValidationStatus(charge, context, info),
      })),
    );
    for (const { charge, status } of results) {
      if (status === 'VALID') {
        continue;
      }
      failures.push({
        id: charge.id,
        status,
        storedLedgerCount: Number(charge.ledger_count ?? 0),
      });
    }
  }

  if (failures.length === 0) {
    return;
  }

  throw new GraphQLError(buildPreconditionMessage(date, failures), {
    extensions: {
      code: 'LEDGER_LOCK_PRECONDITION_FAILED',
      charges: failures.map(({ id, status }) => ({ id, status })),
    },
  });
}
