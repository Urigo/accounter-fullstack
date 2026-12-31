import { GraphQLError } from 'graphql';
import { Injector } from 'graphql-modules';
import { agentClientOf } from '@accounter/yoga-plugin-agent-api';
import { EMPTY_UUID } from '../../../shared/constants.js';
import { BusinessTripEmployeePaymentsProvider } from '../../business-trips/providers/business-trips-employee-payments.provider.js';
import { DepreciationDisposalsProvider } from '../../depreciation/providers/depreciation-disposals.provider.js';
import { DepreciationProvider } from '../../depreciation/providers/depreciation.provider.js';
import { DocumentsProvider } from '../../documents/providers/documents.provider.js';
import { SecurityExecutionChargesProvider } from '../../foreign-securities/providers/security-execution-charges.provider.js';
import { MiscExpensesProvider } from '../../misc-expenses/providers/misc-expenses.provider.js';
import { SalariesProvider } from '../../salaries/providers/salaries.provider.js';
import { TransactionsProvider } from '../../transactions/providers/transactions.provider.js';
import { ChargeDiscussionsProvider } from '../providers/charge-discussions.provider.js';
import { ChargesProvider } from '../providers/charges.provider.js';
import { deleteCharges } from './delete-charges.helper.js';

type ByChargeIdLoader = {
  clear: (chargeId: string) => unknown;
  load: (chargeId: string) => Promise<readonly unknown[]>;
};

/** Records about to leave a charge, by id: what a move to another charge takes with it. */
export interface RecordsLeavingCharge {
  transactionIds?: ReadonlyArray<string | null | undefined>;
  documentIds?: ReadonlyArray<string | null | undefined>;
  miscExpenseIds?: ReadonlyArray<string | null | undefined>;
  /** by the id of their trip expense: the payment of an employee's expense goes with its invoice */
  employeePaymentIds?: ReadonlyArray<string | null | undefined>;
}

/** What a caller deleting a charge on purpose deletes with it; see `isChargeEmpty`. */
interface DeletedWithCharge {
  dismissSecurityExecutions?: boolean;
  deleteDiscussions?: boolean;
}

/**
 * The loaders of everything that counts as the content of a charge, each with the kind of record
 * it loads when a move can take that kind out of the charge. One list, so that "is empty" and
 * "would be empty without these" can never disagree about what a charge holds.
 */
function contentLoaders(
  injector: Injector,
  { dismissSecurityExecutions = false, deleteDiscussions = false }: DeletedWithCharge,
): Array<{ loader: ByChargeIdLoader; leaving?: keyof RecordsLeavingCharge }> {
  return [
    {
      loader: injector.get(TransactionsProvider).transactionsByChargeIDLoader,
      leaving: 'transactionIds',
    },
    {
      loader: injector.get(DocumentsProvider).getDocumentsByChargeIdLoader,
      leaving: 'documentIds',
    },
    {
      loader: injector.get(MiscExpensesProvider).getExpensesByChargeIdLoader,
      leaving: 'miscExpenseIds',
    },
    { loader: injector.get(SalariesProvider).getSalaryRecordsByChargeIdLoader },
    {
      loader: injector.get(BusinessTripEmployeePaymentsProvider)
        .getBusinessTripEmployeePaymentsByChargeIdLoader,
      leaving: 'employeePaymentIds',
    },
    { loader: injector.get(DepreciationProvider).getDepreciationRecordsByChargeIdLoader },
    { loader: injector.get(DepreciationDisposalsProvider).getDisposalsByChargeIdLoader },
    ...(dismissSecurityExecutions
      ? []
      : [
          {
            loader: injector.get(SecurityExecutionChargesProvider)
              .linkedExecutionIdsByChargeIdLoader,
          },
        ]),
    // A charge's own discussions: no move takes them out of it.
    ...(deleteDiscussions
      ? []
      : [{ loader: injector.get(ChargeDiscussionsProvider).discussionIdsByChargeIdLoader }]),
  ];
}

/**
 * Whether a charge holds nothing: no transactions, documents or misc expenses, and none of the
 * other records that hang off a charge (salary records, business trip employee payments,
 * depreciation records, asset disposals, securities executions it books directly), and no
 * discussions of its own. Those are content of their own, so a charge holding any of them is not
 * empty: a move that leaves a charge with only its discussions keeps the charge. Records that only
 * annotate a charge (tags, ledger records, balance cancellations, …) are not counted:
 * `deleteCharges` deletes them with the charge. Discussions on the charge's documents and
 * transactions are not counted either: they belong to those items and follow them.
 *
 * `dismissSecurityExecutions` and `deleteDiscussions` are for a user deleting the charge on
 * purpose (`deleteCharge`): what they name then does not count, because the delete takes it.
 * Deleting the charge dismisses the securities executions it books directly (their link row keeps
 * a NULL charge, so ingestion does not recreate the charge), and deletes its own discussions once
 * the user has confirmed how many. Automatic cleanup must never pass either: a charge holding only
 * a stock distribution, or only discussions, is not a ghost.
 *
 * The per-charge loader entries are cleared first, so the check reflects the
 * current DB state rather than what an earlier read in the same request cached
 * (callers run it right after moving / deleting records).
 */
export async function isChargeEmpty(
  chargeId: string,
  injector: Injector,
  deletedWithCharge: DeletedWithCharge = {},
): Promise<boolean> {
  return wouldChargeBeEmpty(chargeId, {}, injector, deletedWithCharge);
}

/** Whether a charge would hold nothing once the given records left it. See `isChargeEmpty`. */
async function wouldChargeBeEmpty(
  chargeId: string,
  leaving: RecordsLeavingCharge,
  injector: Injector,
  deletedWithCharge: DeletedWithCharge = {},
): Promise<boolean> {
  const remaining = await Promise.all(
    contentLoaders(injector, deletedWithCharge).map(async ({ loader, leaving: kind }) => {
      loader.clear(chargeId);
      const rows = await loader.load(chargeId);
      const gone = new Set(kind ? leaving[kind] : []);
      return gone.size
        ? rows.filter(row => !gone.has((row as { id?: string | null } | null)?.id))
        : rows;
    }),
  );

  return remaining.every(rows => rows.length === 0);
}

/**
 * The charges among `chargeIds` that a move would leave empty, and that `deleteChargesIfEmpty`
 * would therefore delete after it: those that hold nothing but the records that are leaving.
 * Ids in `keepChargeIds` (the charge the records move into) are never among them.
 */
export async function chargesEmptiedByMove(
  chargeIds: ReadonlyArray<string | null | undefined>,
  leaving: RecordsLeavingCharge,
  injector: Injector,
  options: { keepChargeIds?: ReadonlyArray<string | null | undefined> } = {},
): Promise<string[]> {
  const keepChargeIds = new Set(options.keepChargeIds ?? []);
  const candidateIds = [
    ...new Set(
      chargeIds.filter(
        (id): id is string =>
          typeof id === 'string' && id.length > 0 && id !== EMPTY_UUID && !keepChargeIds.has(id),
      ),
    ),
  ];
  const emptied = await Promise.all(
    candidateIds.map(async chargeId =>
      (await wouldChargeBeEmpty(chargeId, leaving, injector)) ? chargeId : null,
    ),
  );
  return emptied.filter((id): id is string => !!id);
}

/**
 * For a request that declares an agent client: refuses a move that would leave a charge empty.
 *
 * An emptied charge is deleted after the move (`deleteChargesIfEmpty`), with its description,
 * its tags and its ledger records. That is what `mergeCharges` and `deleteCharge` do, and an
 * agent gets those only with a preview and a confirmation (`@agent(destructive: true)`). Without
 * this check, moving the last record out of a charge would be the same deletion with neither.
 *
 * Call it before the move, with the charges the records are on. Other callers are not affected:
 * for them the cleanup after the move stays as it is. A charge with discussions of its own is not
 * left empty (`isChargeEmpty`): it is kept, so a move out of it is not refused.
 */
export async function refuseAgentMoveThatEmptiesCharge(
  context: { injector: Injector; request?: Request },
  formerChargeIds: ReadonlyArray<string | null | undefined>,
  leaving: RecordsLeavingCharge,
  keepChargeIds: ReadonlyArray<string | null | undefined> = [],
): Promise<void> {
  if (!agentClientOf(context.request)) {
    return;
  }
  const emptied = await chargesEmptiedByMove(formerChargeIds, leaving, context.injector, {
    keepChargeIds,
  });
  if (emptied.length === 0) {
    return;
  }
  const charges = emptied.map(id => `"${id}"`).join(', ');
  throw new GraphQLError(
    `Not applied: this would leave charge ${charges} with nothing in it, and an empty charge is deleted, with its description and tags. To an agent a charge is deleted only with a confirmation. Use mergeCharges to move everything the charge holds into another charge, or deleteCharge to remove it.`,
    { extensions: { code: 'AGENT_WOULD_DELETE_CHARGE', chargeIds: emptied } },
  );
}

/**
 * Delete the given charges that are left empty (see `isChargeEmpty`), to avoid
 * leaving ghost charges behind once their transactions / documents / misc
 * expenses were moved elsewhere or deleted. Call it after the write succeeded,
 * with the charges the records were taken off.
 *
 * Empty / EMPTY_UUID ids are ignored, the list is de-duplicated, and ids in
 * `keepChargeIds` (e.g. the charge the records were just moved into) are never
 * deleted.
 *
 * Cleanup is best-effort: the preceding write is already committed, so a
 * failure to check or delete a charge is logged and that charge is skipped
 * rather than failing the caller.
 *
 * Returns the ids of the charges actually deleted.
 */
export async function deleteChargesIfEmpty(
  chargeIds: ReadonlyArray<string | null | undefined>,
  injector: Injector,
  options: { keepChargeIds?: ReadonlyArray<string | null | undefined> } = {},
): Promise<string[]> {
  const keepChargeIds = new Set(options.keepChargeIds ?? []);
  const candidateIds = [
    ...new Set(
      chargeIds.filter(
        (id): id is string =>
          typeof id === 'string' && id.length > 0 && id !== EMPTY_UUID && !keepChargeIds.has(id),
      ),
    ),
  ];
  if (candidateIds.length === 0) {
    return [];
  }

  const chargesProvider = injector.get(ChargesProvider);

  const emptyChargeIds = await Promise.all(
    candidateIds.map(async chargeId => {
      try {
        const charge = await chargesProvider.getChargeByIdLoader.load(chargeId);
        if (!charge) {
          return null;
        }
        return (await isChargeEmpty(chargeId, injector)) ? chargeId : null;
      } catch (e) {
        console.error(`Failed to check whether charge ID="${chargeId}" is empty:`, e);
        return null;
      }
    }),
  ).then(ids => ids.filter((id): id is string => !!id));

  const deletedChargeIds: string[] = [];
  await Promise.all(
    emptyChargeIds.map(async chargeId => {
      try {
        await deleteCharges([chargeId], injector);
        chargesProvider.invalidateCharge(chargeId);
        deletedChargeIds.push(chargeId);
      } catch (e) {
        console.error(`Failed to delete empty charge ID="${chargeId}":`, e);
      }
    }),
  );

  return deletedChargeIds;
}
