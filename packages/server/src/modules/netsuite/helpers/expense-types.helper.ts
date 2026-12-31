import type { Injector } from 'graphql-modules';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { guessTripCategory, shareWord } from '../../business-trips/helpers/expense-words.helper.js';
import type { EmployeeExpenseRow } from '../../employee-expenses/providers/employee-expenses.provider.js';
import {
  ExpenseTypesProvider,
  type ExpenseTypeRow,
} from '../../employee-expenses/providers/expense-types.provider.js';
import {
  NetSuiteSettingsProvider,
  type NetSuiteExpenseMappingRow,
} from '../providers/netsuite-settings.provider.js';
import type { LineSubject, TypedLine } from './import-plan.helper.js';
import type { NetSuiteContext, NetSuiteSettings } from './netsuite-context.helper.js';
import { isUsableCategory, storedLists, type NetSuiteLists } from './netsuite-lists.helper.js';

/**
 * What an expense type is called in Accounter and in NetSuite: the expense category, the account and
 * the tax codes it is booked with there.
 */
export type Mapping = {
  categoryId: string | null;
  accountId: string | null;
  tripTaxCodeId: string | null;
  localTaxCodeId: string | null;
};

/** What each expense type is booked with in NetSuite, by the id of the type */
export type Mappings = ReadonlyMap<string, Mapping>;

/**
 * An account that is not chosen is the one the expense category posts to. A category that the
 * subsidiary cannot use, as after another subsidiary was chosen, counts as not chosen.
 */
export function toMappings(
  rows: readonly NetSuiteExpenseMappingRow[],
  categories: NetSuiteLists['EXPENSE_CATEGORY'],
  subsidiaryId: string | null,
): Mappings {
  return new Map(
    rows.map(row => {
      const category = row.category_id ? categories.get(row.category_id) : undefined;
      return [
        row.type_id,
        {
          categoryId:
            category && !isUsableCategory(category, subsidiaryId) ? null : row.category_id,
          accountId: row.account_id ?? category?.accountId ?? null,
          tripTaxCodeId: row.trip_tax_code_id,
          localTaxCodeId: row.local_tax_code_id,
        },
      ];
    }),
  );
}

export async function expenseMappings(
  injector: Injector,
  context: Pick<NetSuiteContext, 'ownerId' | 'accountId' | 'settings'>,
): Promise<Mappings> {
  const [rows, { EXPENSE_CATEGORY }] = await Promise.all([
    injector.get(NetSuiteSettingsProvider).getMappings(context.ownerId, context.accountId),
    storedLists(injector, context),
  ]);
  return toMappings(rows, EXPENSE_CATEGORY, context.settings.subsidiaryId);
}

/**
 * The tax code an expense is sent with: the one chosen for it, the one of its type, or the one of
 * the settings. Trips abroad and what was bought here have a tax code each.
 */
export function taxCodeOf(
  expense: Pick<EmployeeExpenseRow, 'tax_code_id' | 'business_trip_id'>,
  mapping: Pick<Mapping, 'tripTaxCodeId' | 'localTaxCodeId'>,
  settings: Pick<NetSuiteSettings, 'tripTaxCodeId' | 'localTaxCodeId'>,
): string | null {
  return (
    expense.tax_code_id ??
    (expense.business_trip_id
      ? (mapping.tripTaxCodeId ?? settings.tripTaxCodeId)
      : (mapping.localTaxCodeId ?? settings.localTaxCodeId))
  );
}

/** What of an expense type tells whether a line of NetSuite is one */
export type FoundType = Pick<
  ExpenseTypeRow,
  'id' | 'name' | 'scope' | 'trip_category' | 'is_active'
>;

/**
 * Finds the expense type of a line of NetSuite: by its category, or else by its account.
 *
 * Several types may share one, as when NetSuite has a single category for all that has to do with a
 * car. Then the words of the line decide, after them the name of the category, and at last the order
 * of the types.
 */
export function findType<T extends FoundType>(
  types: readonly T[],
  mappings: Mappings,
  { subject, description, travelRecordId }: TypedLine,
): T | undefined {
  const mappedTo = (key: 'categoryId' | 'accountId') =>
    types.filter(({ id }) => subject[key] && mappings.get(id)?.[key] === subject[key]);
  const byCategory = mappedTo('categoryId');
  let candidates = byCategory.length > 0 ? byCategory : mappedTo('accountId');

  const narrowTo = (isMeant: (type: T) => boolean) => {
    const meant = candidates.filter(isMeant);
    if (meant.length > 0) {
      candidates = meant;
    }
  };
  narrowTo(type => type.is_active);
  narrowTo(type => type.scope !== (travelRecordId ? 'LOCAL' : 'TRIP'));
  for (const text of [description, subject.name]) {
    const tripCategory = guessTripCategory(text);
    narrowTo(type => shareWord(type.name, text));
    narrowTo(type => tripCategory !== 'OTHER' && type.trip_category === tripCategory);
  }
  narrowTo(type => !travelRecordId && type.scope === 'LOCAL');
  return candidates[0];
}

/**
 * Where NetSuite has one category or account for whatever a trip costs, a type that only has its
 * name does not tell a flight from a hotel. The words of the line do, when they name one of them.
 */
function typeInWords<T extends FoundType>(
  types: readonly T[],
  { subject, description, travelRecordId }: TypedLine,
  found: T,
): T | undefined {
  const tripCategory = guessTripCategory(description);
  if (
    !travelRecordId ||
    found.trip_category !== 'OTHER' ||
    found.name !== subject.name ||
    tripCategory === 'OTHER'
  ) {
    return undefined;
  }
  return types.find(
    type => type.is_active && type.scope !== 'LOCAL' && type.trip_category === tripCategory,
  );
}

/**
 * Makes sure that there is an expense type for each of these, by what NetSuite calls it, and returns
 * how to tell the type of a line that has one of them. A category or an account that no type is
 * mapped to becomes a type of the same name, with a first guess at the part of a trip it is, for the
 * bookkeeper to correct in the settings.
 */
export async function typesOfSubjects(
  injector: Injector,
  {
    ownerId,
    accountId,
    settings: { subsidiaryId },
  }: Pick<NetSuiteContext, 'ownerId' | 'accountId' | 'settings'>,
  subjects: readonly LineSubject[],
): Promise<(line: TypedLine) => ExpenseTypeRow> {
  const typesProvider = injector.get(ExpenseTypesProvider);
  const settings = injector.get(NetSuiteSettingsProvider);
  const { EXPENSE_CATEGORY } = await storedLists(injector, { ownerId, accountId });

  const { types, mappings } = await injector.get(TenantAwareDBClient).transaction(async client => {
    await typesProvider.lockSetup(ownerId, client);
    const types = await typesProvider.getTypes(ownerId, client);
    const rows = await settings.getMappings(ownerId, accountId, client);
    const mappings = new Map(toMappings(rows, EXPENSE_CATEGORY, subsidiaryId));
    for (const subject of subjects) {
      const { categoryId, name } = subject;
      let type =
        findType(types, mappings, { subject, description: null, travelRecordId: null }) ??
        types.find(type => type.name === name);
      if (!type) {
        const [created] = await typesProvider.insertTypes(
          [
            {
              ownerId,
              name,
              scope: 'BOTH',
              tripCategory: guessTripCategory(name),
              taxCategoryId: null,
              needsReceipt: true,
              isActive: true,
              position: Math.max(0, ...types.map(({ position }) => position)) + 1,
            },
          ],
          client,
        );
        if (!created) {
          throw new Error(`Failed to create an expense type for ${categoryId ?? name}`);
        }
        type = created;
        types.push(created);
      }
      if (!mappings.has(type.id)) {
        const mapping = {
          categoryId,
          accountId: subject.accountId,
          tripTaxCodeId: null,
          localTaxCodeId: null,
        };
        await settings.saveMappings(ownerId, accountId, [{ typeId: type.id, ...mapping }], client);
        mappings.set(type.id, mapping);
      }
    }
    return { types, mappings };
  });
  typesProvider.clearCache();
  return line => {
    const type =
      findType(types, mappings, line) ?? types.find(({ name }) => name === line.subject.name);
    if (!type) {
      throw new Error(`No expense type was prepared for "${line.subject.name}"`);
    }
    return typeInWords(types, line, type) ?? type;
  };
}
