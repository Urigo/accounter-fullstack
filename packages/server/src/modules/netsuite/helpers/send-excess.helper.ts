import type { Injector } from 'graphql-modules';
import { roundToAgorot } from '../../../shared/helpers/index.js';
import type { TripCategory } from '../../employee-expenses/helpers/expense-rules.helper.js';
import { ExpenseTypesProvider } from '../../employee-expenses/providers/expense-types.provider.js';
import { NetSuiteProvider } from '../providers/netsuite.provider.js';
import { excessJournalBody } from './expense-documents.helper.js';
import {
  expenseMappings,
  findType,
  type FoundType,
  type Mappings,
} from './expense-types.helper.js';
import { isEntryFor, tripMovedBy } from './external-ids.helper.js';
import { badInput, notSetUp, type NetSuiteContext } from './netsuite-context.helper.js';
import { storedFormIds } from './netsuite-forms.helper.js';
import {
  costOf,
  countsFor,
  isCostLine,
  isExcessLine,
  type NetSuitePostedLine,
} from './posted-lines.helper.js';
import {
  ensureTravelRecord,
  findNetSuiteEmployee,
  netSuiteEmployeeOf,
  refreshDocuments,
  requireCurrency,
  requireSubsidiary,
} from './send-expenses.helper.js';
import { excessOfTraveller } from './traveller-excess.helper.js';
import {
  markNeedless,
  pushEntry,
  storeEntries,
  tripInNetSuite,
  type TravellerInNetSuite,
} from './trip-entries.helper.js';
import { workInParts } from './work-in-parts.helper.js';

/** The words of a category in the memo of the entry, which the accountant reads in NetSuite */
const CATEGORY_WORDS: Record<TripCategory, string> = {
  FLIGHT: 'flights',
  ACCOMMODATION: 'lodging',
  TRAVEL_AND_SUBSISTENCE: 'travel and subsistence',
  CAR_RENTAL: 'car rental',
  OTHER: 'other costs',
};

/** Which part of a trip a line of NetSuite is; undefined when neither its account nor its words tell */
function categoryOf(
  line: NetSuitePostedLine,
  types: readonly FoundType[],
  mappings: Mappings,
): TripCategory | null | undefined {
  return findType(types, mappings, {
    subject: { categoryId: null, accountId: line.accountId, name: line.accountName },
    description: line.memo ?? line.transactionMemo,
    travelRecordId: line.travelRecordId,
  })?.trip_category;
}

const totalOf = (lines: readonly NetSuitePostedLine[]) =>
  lines.reduce((sum, line) => sum + costOf(line), 0);

/** Less than this is what rounding left of costs that somebody took away again */
const HALF_AN_AGORA = 0.005;

/**
 * The account a part of a trip was booked on in NetSuite, which its excess is taken out of: the one
 * most of it was posted to, in the first of the `books` that have any of it, or else the one its
 * type is mapped to.
 */
export function accountOfCategory(
  category: TripCategory,
  types: readonly FoundType[],
  mappings: Mappings,
  books: ReadonlyArray<readonly NetSuitePostedLine[]>,
): string | null {
  for (const posted of books) {
    const ofCategory = posted.filter(
      line => isCostLine(line) && categoryOf(line, types, mappings) === category,
    );
    const [largest] = [...Map.groupBy(ofCategory, line => line.accountId)]
      .map(([accountId, lines]) => ({ accountId, amount: totalOf(lines) }))
      .filter(({ amount }) => amount >= HALF_AN_AGORA)
      .sort((a, b) => b.amount - a.amount);
    if (largest) {
      return largest.accountId;
    }
  }
  const ofCategory = types.filter(type => type.trip_category === category);
  const mapped = [
    ...ofCategory.filter(type => type.is_active),
    ...ofCategory.filter(type => !type.is_active),
  ];
  return mapped.map(type => mappings.get(type.id)?.accountId).find(Boolean) ?? null;
}

/**
 * The company whose books the excess of a traveller is moved in: one that has such costs, by the
 * first of the `books` where any company has them. An entry that is `standing` already stays where
 * it is, as NetSuite does not let it move to other books. Otherwise this business comes first, and
 * then the company the traveller works for, whose books have what they paid themselves. That one it
 * is also before anything was booked.
 */
export function companyOfExcess(
  { standing, own, employer }: Record<'standing' | 'own' | 'employer', string | null>,
  books: ReadonlyArray<readonly NetSuitePostedLine[]>,
): string | null {
  for (const costs of books) {
    const companies = [...Map.groupBy(costs.filter(isCostLine), line => line.subsidiaryId)]
      .filter(([, lines]) => totalOf(lines) >= HALF_AN_AGORA)
      .map(([subsidiaryId]) => subsidiaryId);
    const company = [standing, own, employer, ...companies].find(
      id => id !== null && companies.includes(id),
    );
    if (company) {
      return company;
    }
  }
  return standing ?? employer ?? own;
}

/**
 * The excess of the same costs that another company of the group booked, with which a new entry here
 * would count it twice. The company `isCharged` when it is the one this business charged the trip
 * to. Otherwise it charged the trip here, and moved the excess only after that: it comes along once
 * the company charges the trip again.
 */
export function excessBookedElsewhere(
  { lines, charge }: Pick<TravellerInNetSuite, 'lines' | 'charge'>,
  own: string | null,
  excessAccountId: string,
): { line: NetSuitePostedLine; isCharged: boolean } | null {
  const isExcess = (line: NetSuitePostedLine) => isExcessLine(line, excessAccountId);
  const elsewhere = lines.filter(line => line.subsidiaryId !== own && isExcess(line));
  for (const [company, booked] of Map.groupBy(elsewhere, line => line.subsidiaryId)) {
    const [line] = booked;
    if (totalOf(booked) < HALF_AN_AGORA) {
      continue;
    }
    if (charge.some(({ subsidiaryId }) => subsidiaryId === company)) {
      return { line: line!, isCharged: true };
    }
    const isLeftBehind = booked.some(({ externalId }) => {
      const tripId = tripMovedBy({ externalId });
      const chargedHere = lines.filter(
        line =>
          tripId !== null && line.subsidiaryId === own && isEntryFor('RECHARGE', line, tripId),
      );
      return chargedHere.length > 0 && !chargedHere.some(isExcess);
    });
    if (isLeftBehind) {
      return { line: line!, isCharged: false };
    }
  }
  return null;
}

/** Stops an entry that would count costs twice, or that NetSuite would refuse */
function requireSoundEntry(
  { attendee, netsuiteId, ...traveller }: TravellerInNetSuite,
  {
    own,
    company,
    excessAccountId,
  }: { own: string | null; company: string | null; excessAccountId: string },
): void {
  const { name } = attendee;
  if (!netsuiteId) {
    const elsewhere = excessBookedElsewhere(traveller, own, excessAccountId);
    if (!elsewhere) {
      return;
    }
    const { line, isCharged } = elsewhere;
    const other = line.subsidiaryName ?? line.subsidiaryId;
    const number = line.transactionNumber ?? line.transactionId;
    throw badInput(
      isCharged
        ? `${other}, which this trip was charged to, has the excess expenses of ${name} in its books already: journal entry ${number}. To book them here instead, delete that entry in NetSuite first, and try again`
        : `${other} booked the excess expenses of ${name} in journal entry ${number}, after it charged this trip to you. Ask it to charge the trip again, so that they come along, and then bring the expenses from NetSuite in`,
    );
  }
  const standing = traveller.lines.find(line => line.transactionId === netsuiteId);
  if (standing && standing.subsidiaryId !== company) {
    const other = standing.subsidiaryName ?? standing.subsidiaryId;
    const number = standing.transactionNumber ?? netsuiteId;
    throw badInput(
      `The excess expenses of ${name} are in the books of ${other}, which have none of these costs any more. Delete journal entry ${number} in NetSuite, and try again`,
    );
  }
}

/**
 * Moves the part of a trip above the tax ceilings to the account of excess expenses, with one
 * journal entry for each traveller. Sending it again updates the same entries. Returns the ids of
 * the documents; a traveller with no excess has none.
 */
export async function sendExcess(
  injector: Injector,
  context: NetSuiteContext,
  tripId: string,
  onlyEmployeeId?: string,
): Promise<string[]> {
  const { ownerId, localCurrency, settings } = context;
  const { excessAccountId } = settings;
  if (!excessAccountId) {
    throw notSetUp('Choose the NetSuite account of excess expenses in the NetSuite settings first');
  }
  const [{ trip, travellers, sentIds }, types, mappings, forms] = await Promise.all([
    tripInNetSuite(injector, context, {
      tripId,
      purpose: 'EXCESS',
      employeeIds: onlyEmployeeId ? [onlyEmployeeId] : null,
    }),
    injector.get(ExpenseTypesProvider).getTypes(ownerId),
    expenseMappings(injector, context),
    storedFormIds(injector, context),
  ]);

  const own = settings.subsidiaryId;
  // in the books of this business, or what it sent into those of the company the traveller works for
  const isOwn = ({ subsidiaryId, externalId }: NetSuitePostedLine) =>
    !own || subsidiaryId === own || (externalId !== null && sentIds.has(externalId));

  const excesses = await Promise.all(
    travellers.map(async traveller => {
      const { attendee, lines, netsuiteId } = traveller;
      const [{ rows, problem }, employee] = await Promise.all([
        excessOfTraveller(injector, trip, attendee.id),
        findNetSuiteEmployee(injector, context, attendee.id),
      ]);
      if (!rows) {
        throw badInput(
          `The excess expenses of ${attendee.name} cannot be computed yet: ${problem}`,
        );
      }
      const parts = rows
        .filter(row => row.type !== 'TOTAL')
        .map(row => ({
          category: row.type as TripCategory,
          amount: roundToAgorot(row.excessExpenditure?.raw ?? 0),
        }))
        .filter(part => part.amount > 0);
      // The excess is taken out of where the costs were booked, whatever an earlier entry already
      // moved. When another company paid for some, its books say on which accounts they are.
      const costs = lines.filter(
        line =>
          countsFor(tripId, line) &&
          !isEntryFor('EXCESS', line) &&
          !isExcessLine(line, excessAccountId),
      );
      const ownCosts = costs.filter(isOwn);
      const aboveCeilings = ownCosts.filter(line =>
        parts.some(({ category }) => category === categoryOf(line, types, mappings)),
      );
      const standing = lines.find(line => line.transactionId === netsuiteId)?.subsidiaryId ?? null;
      const companyFor = (employer: string | null) =>
        companyOfExcess({ standing, own, employer }, [aboveCeilings, ownCosts]);

      const company = companyFor(employee?.subsidiaryId ?? null);
      if (parts.length > 0) {
        requireSoundEntry(traveller, { own, company, excessAccountId });
      }
      const books = [costs.filter(line => line.subsidiaryId === company), costs];
      return { ...traveller, companyFor, books, parts };
    }),
  );

  // the accounts of everyone first, so that one that is missing stops it before anything is sent
  const entries = excesses
    .filter(({ parts }) => parts.length > 0)
    .map(({ books, parts, ...traveller }) => ({
      ...traveller,
      date: traveller.attendee.departure!,
      memo: `Excess expenses of ${traveller.attendee.name}, ${trip.name}`,
      total: roundToAgorot(parts.reduce((sum, part) => sum + part.amount, 0)),
      parts: parts.map(part => {
        const account = accountOfCategory(part.category, types, mappings, books);
        if (!account) {
          throw notSetUp(
            `Choose the NetSuite account of a type of expense for ${CATEGORY_WORDS[part.category]} in the NetSuite settings first`,
          );
        }
        return {
          accountId: account,
          amount: part.amount,
          memo: `Excess ${CATEGORY_WORDS[part.category]}, ${trip.name}`,
        };
      }),
    }));

  const ids = await storeEntries(
    injector,
    context,
    { tripId, purpose: 'EXCESS', recordType: 'JOURNAL_ENTRY', currency: localCurrency },
    entries,
  );
  const needless = await markNeedless(
    injector,
    context,
    excesses.filter(({ parts }) => parts.length === 0),
    'This traveller has no excess expenses any more, so delete this journal entry in NetSuite',
  );

  // those this does not get to stay PENDING, and can be sent one by one
  await workInParts(
    entries.map((entry, index) => ({ ...entry, id: ids[index]! })),
    ({ id, attendee, companyFor, date, memo, total, parts }) =>
      pushEntry(injector, context, { id, memo, date, total }, async () => {
        const employee = await netSuiteEmployeeOf(injector, context, attendee.id);
        const [travelRecord, currencyIds] = await Promise.all([
          ensureTravelRecord(injector, context, {
            tripId,
            employeeId: attendee.id,
            netSuiteEmployeeId: employee.id,
          }),
          injector.get(NetSuiteProvider).getCurrencyIds(),
        ]);
        return excessJournalBody({
          excessAccountId,
          subsidiaryId: requireSubsidiary(companyFor(employee.subsidiaryId)),
          formId: forms.JOURNAL_ENTRY,
          currencyId: requireCurrency(currencyIds, localCurrency),
          approve: settings.approveOnSend,
          travelRecordId: travelRecord.id,
          date,
          memo,
          parts,
        });
      }),
  );
  await refreshDocuments(injector, context, ids);
  return [...ids, ...needless];
}
