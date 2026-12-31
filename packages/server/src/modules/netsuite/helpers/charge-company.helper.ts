import type { Injector } from 'graphql-modules';
import { roundToAgorot } from '../../../shared/helpers/index.js';
import { NetSuiteSettingsProvider } from '../providers/netsuite-settings.provider.js';
import { NetSuiteProvider } from '../providers/netsuite.provider.js';
import { rechargeJournalBody, type GroupBalance } from './expense-documents.helper.js';
import { isEntryFor } from './external-ids.helper.js';
import { isAccounterCurrency } from './import-plan.helper.js';
import { badInput, notSetUp, type NetSuiteContext } from './netsuite-context.helper.js';
import { storedLists, type NetSuiteListItem } from './netsuite-lists.helper.js';
import type { NetSuiteGroupAccount } from './netsuite.helper.js';
import {
  costsByAccount,
  countsFor,
  isCostLine,
  isExcessLine,
  type NetSuitePostedLine,
} from './posted-lines.helper.js';
import { refreshDocuments, requireCurrency, requireSubsidiary } from './send-expenses.helper.js';
import { markNeedless, pushEntry, storeEntries, tripInNetSuite } from './trip-entries.helper.js';
import { workInParts } from './work-in-parts.helper.js';

type Company = Pick<NetSuiteListItem, 'id' | 'name' | 'currency'>;

/** The account, for a line in the books of the company; NetSuite refuses one the company cannot use */
function accountIn(
  company: Company,
  accounts: ReadonlyMap<string, NetSuiteGroupAccount>,
  accountId: string,
): NetSuiteGroupAccount {
  const account = accounts.get(accountId);
  if (!account) {
    throw notSetUp(
      'An account that was chosen for charging other companies is not in NetSuite any more, so choose another one in the NetSuite settings',
    );
  }
  // NetSuite lists the companies below as well for an account that includes the children of one
  if (account.subsidiaryIds.length > 0 && !account.subsidiaryIds.includes(company.id)) {
    const name = [account.number, account.name].filter(Boolean).join(' ');
    throw notSetUp(
      `${company.name} cannot use the account ${name} in NetSuite. Add the company to the subsidiaries of that account there, and try again`,
    );
  }
  return account;
}

/**
 * How a line in the books of one company says which other company it owes, or is owed by. NetSuite
 * wants it said in another way on each kind of account, and refuses it on a plain one.
 */
export async function groupBalance(
  netSuite: Pick<NetSuiteProvider, 'getGroupPartners'>,
  account: NetSuiteGroupAccount,
  company: Company,
  other: Company,
): Promise<GroupBalance> {
  const accountId = account.id;
  const partnerIn = async (kind: 'customer' | 'vendor') =>
    (await netSuite.getGroupPartners(kind)).find(
      partner => partner.companyId === other.id && partner.subsidiaryId === company.id,
    )?.id;
  if (account.type === 'AcctRec') {
    const entityId = await partnerIn('customer');
    if (!entityId) {
      throw notSetUp(
        `Accounter found no customer of ${company.name} in NetSuite that represents ${other.name}. Add one there, or choose an account that is not a receivable one`,
      );
    }
    return { accountId, entityId, companyId: null };
  }
  if (account.type === 'AcctPay') {
    const entityId = await partnerIn('vendor');
    if (!entityId) {
      throw notSetUp(
        `Accounter found no vendor of ${company.name} in NetSuite that represents ${other.name}. Add one there, or choose an account that is not a payable one`,
      );
    }
    return { accountId, entityId, companyId: null };
  }
  return { accountId, entityId: null, companyId: account.isEliminated ? other.id : null };
}

/** What the trip cost in the books of the company */
function costsIn(
  { id }: Company,
  tripId: string,
  lines: readonly NetSuitePostedLine[],
): NetSuitePostedLine[] {
  const costs = lines.filter(
    line => line.subsidiaryId === id && isCostLine(line) && countsFor(tripId, line),
  );
  // an entry of the excess only moves costs, so without any there is nothing yet
  return costs.every(line => isEntryFor('EXCESS', line)) ? [] : costs;
}

/**
 * Charges what a trip cost to another company of the group, with one journal entry between the two
 * for each traveller: the costs leave the books of this business and go to the other company's, on
 * the same accounts. Doing it again updates the same entries, also for a different company. Returns
 * the ids of the documents; a traveller without costs in NetSuite has none.
 */
export async function chargeTripToCompany(
  injector: Injector,
  context: NetSuiteContext,
  {
    tripId,
    companyId,
    employeeIds,
  }: { tripId: string; companyId: string; employeeIds?: readonly string[] | null },
): Promise<string[]> {
  const { ownerId, accountId, localCurrency, settings } = context;
  const netSuite = injector.get(NetSuiteProvider);
  const subsidiaryId = requireSubsidiary(settings.subsidiaryId);
  const [{ SUBSIDIARY: companies }, chosen] = await Promise.all([
    storedLists(injector, context),
    injector.get(NetSuiteSettingsProvider).getGroupCompanies(ownerId, accountId),
  ]);
  const company = companies.get(subsidiaryId);
  const other = companies.get(companyId);
  if (!company || !other) {
    throw badInput(
      'One of the choices is not in your NetSuite account, so refresh the lists and choose again',
    );
  }
  if (other === company) {
    throw badInput('Choose another company than the one whose books these are');
  }
  const { receivable_account_id: receivableId, payable_account_id: payableId } =
    chosen.find(company => company.subsidiary_id === other.id) ?? {};
  if (!receivableId || !payableId) {
    throw notSetUp(`Choose the accounts for charging ${other.name} in the NetSuite settings first`);
  }
  const currency = company.currency ?? localCurrency;
  if (!isAccounterCurrency(currency)) {
    throw badInput(
      `Accounter does not keep ${currency}, the currency of the books of ${company.name}`,
    );
  }

  const { trip, travellers } = await tripInNetSuite(injector, context, {
    tripId,
    purpose: 'RECHARGE',
    employeeIds,
  });
  const charges = travellers.map(({ lines, ...traveller }) => {
    const own = costsIn(company, tripId, lines);
    const costs = [false, true].flatMap(isExcess =>
      costsByAccount(
        own.filter(line => isExcessLine(line, settings.excessAccountId) === isExcess),
      ).map(cost => ({ ...cost, isExcess })),
    );
    return {
      ...traveller,
      costs,
      date: own
        .map(line => line.date)
        .sort()
        .at(-1)!,
      memo: `Trip of ${traveller.attendee.name}, ${trip.name}, charged to ${other.name}`,
      total: roundToAgorot(costs.reduce((sum, cost) => sum + cost.amount, 0)),
    };
  });
  const charged = charges.filter(({ costs }) => costs.length > 0);

  // whatever stops it is found before anything is stored or sent
  const costAccounts = new Set(charged.flatMap(({ costs }) => costs.map(cost => cost.accountId)));
  const accounts = await netSuite.getGroupAccounts([receivableId, payableId, ...costAccounts]);
  for (const id of costAccounts) {
    accountIn(other, accounts, id);
  }
  const receivableAccount = accountIn(company, accounts, receivableId);
  const payableAccount = accountIn(other, accounts, payableId);
  const [receivable, payable, currencyIds] = await Promise.all([
    groupBalance(netSuite, receivableAccount, company, other),
    groupBalance(netSuite, payableAccount, other, company),
    netSuite.getCurrencyIds(),
  ]);
  const currencyId = requireCurrency(currencyIds, currency);

  const ids = await storeEntries(
    injector,
    context,
    {
      tripId,
      purpose: 'RECHARGE',
      recordType: 'INTERCOMPANY_ENTRY',
      currency,
      rechargedSubsidiaryId: other.id,
    },
    charged,
  );
  const needless = await markNeedless(
    injector,
    context,
    charges.filter(({ costs }) => costs.length === 0),
    'This trip has no costs in NetSuite any more, so delete this journal entry there',
  );

  // those this does not get to stay PENDING, and can be sent one by one
  await workInParts(
    charged.map((charge, index) => ({ ...charge, id: ids[index]! })),
    ({ id, travelRecordId, costs, date, memo, total }) =>
      pushEntry(injector, context, { id, memo, date, total }, async () =>
        rechargeJournalBody({
          subsidiaryId: company.id,
          companyId: other.id,
          currencyId,
          date,
          memo,
          approve: settings.approveOnSend,
          travelRecordId: travelRecordId!,
          costs,
          receivable,
          payable,
        }),
      ),
  );
  await refreshDocuments(injector, context, ids);
  return [...ids, ...needless];
}
