import { z } from 'zod';
import {
  AccountantStatus,
  ChargeFilterType,
  ChargeSortByField,
  ChargeType,
  MissingChargeInfo,
  type ChargeFilter,
} from '../../../gql/graphql.js';
import type { TimelessDateString } from '../../../helpers/dates.js';
import { isObjectEmpty } from '../../../helpers/form.js';
import { TIMELESS_DATE_REGEX } from '../../../helpers/index.js';
import { t } from '../../../i18n/index.js';
import { buildEmptyFormValues } from './constants.js';

const timelessDate = z
  .string()
  .regex(TIMELESS_DATE_REGEX, t('Date must be in format yyyy-mm-dd'))
  .optional();

const idList = z.array(z.string()).optional();

const searchText = z
  .string()
  .optional()
  .refine(
    value => !value || value.trim().length === 0 || value.trim().length >= 2,
    t('Must be at least 2 characters'),
  );

export const chargeFilterFormSchema = z
  .object({
    fromAnyDate: timelessDate,
    toAnyDate: timelessDate,

    byOwners: idList,
    byBusinesses: idList,
    excludedBusinesses: idList,
    byFinancialAccounts: idList,
    excludedFinancialAccounts: idList,
    byTags: idList,
    excludedTags: idList,
    byBusinessTrips: idList,
    byTripTravellers: idList,

    chargesType: z.enum(ChargeFilterType).optional(),
    byChargeTypes: z.array(z.enum(ChargeType)).optional(),
    accountantStatus: z.array(z.enum(AccountantStatus)).optional(),

    freeText: searchText,
    excludedFreeText: searchText,

    withoutInvoice: z.boolean().optional(),
    withoutReceipt: z.boolean().optional(),
    withPaymentsAwaitingReceipt: z.boolean().optional(),
    withoutDocuments: z.boolean().optional(),
    withoutTransactions: z.boolean().optional(),
    withoutLedger: z.boolean().optional(),
    withoutTags: z.boolean().optional(),
    withOpenDocuments: z.boolean().optional(),
    withOpenIssues: z.boolean().optional(),
    withMissingCounterparty: z.boolean().optional(),
    withIncompleteTransfers: z.boolean().optional(),
    unbalanced: z.boolean().optional(),
    missingInfo: z.array(z.enum(MissingChargeInfo)).optional(),

    sortBy: z.object({
      field: z.enum(ChargeSortByField),
      asc: z.boolean(),
    }),
  })
  .refine(value => !value.fromAnyDate || !value.toAnyDate || value.fromAnyDate <= value.toAnyDate, {
    message: t('From date must not be after To date'),
    path: ['fromAnyDate'],
  });

export type ChargeFilterFormValues = z.infer<typeof chargeFilterFormSchema>;

/** URL query parameter the applied filter is persisted under, shared by every charges screen. */
export const CHARGES_FILTER_PARAM = 'chargesFilters';

const timelessDateString = z.custom<TimelessDateString>(
  value => typeof value === 'string' && TIMELESS_DATE_REGEX.test(value),
);

/**
 * The applied filter as read back from the URL: every `ChargeFilter` field, typed as the server
 * takes it (ids as UUIDs, tags as plain strings), so a stale or hand-edited link falls back to no
 * filter instead of failing the query. It covers the fields the form doesn't edit too
 * (`fromDate`, `businessTrip`, ...), so a link carrying them keeps them. Looser than the form schema on purpose: no free-text minimum, no date
 * order — those are input hints, not what makes a filter valid.
 */
export const chargeFilterUrlSchema: z.ZodType<ChargeFilter> = z.object({
  accountantStatus: z.array(z.enum(AccountantStatus)).optional(),
  businessTrip: z.guid().optional(),
  byBusinessTrips: z.array(z.guid()).optional(),
  byTripTravellers: z.array(z.guid()).optional(),
  byBusinesses: z.array(z.guid()).optional(),
  byChargeTypes: z.array(z.enum(ChargeType)).optional(),
  byFinancialAccounts: z.array(z.guid()).optional(),
  byOwners: z.array(z.guid()).optional(),
  byTags: z.array(z.string()).optional(),
  chargesType: z.enum(ChargeFilterType).optional(),
  excludedBusinesses: z.array(z.guid()).optional(),
  excludedFinancialAccounts: z.array(z.guid()).optional(),
  excludedFreeText: z.string().optional(),
  excludedTags: z.array(z.string()).optional(),
  freeText: z.string().optional(),
  fromAnyDate: timelessDateString.optional(),
  fromDate: timelessDateString.optional(),
  missingInfo: z.array(z.enum(MissingChargeInfo)).optional(),
  sortBy: z
    .object({
      field: z.enum(ChargeSortByField),
      asc: z.boolean().optional(),
    })
    .optional(),
  toAnyDate: timelessDateString.optional(),
  toDate: timelessDateString.optional(),
  unbalanced: z.boolean().optional(),
  withMissingCounterparty: z.boolean().optional(),
  withIncompleteTransfers: z.boolean().optional(),
  withOpenDocuments: z.boolean().optional(),
  withOpenIssues: z.boolean().optional(),
  withPaymentsAwaitingReceipt: z.boolean().optional(),
  withoutDocuments: z.boolean().optional(),
  withoutInvoice: z.boolean().optional(),
  withoutLedger: z.boolean().optional(),
  withoutReceipt: z.boolean().optional(),
  withoutTags: z.boolean().optional(),
  withoutTransactions: z.boolean().optional(),
});

/**
 * Seeds the form from an applied filter.
 *
 * The defaults (owner, last-year date range) only seed a fresh filter, meaning none was
 * applied yet. An applied filter is taken as is, on top of the empty form values: a field
 * it leaves out was cleared by the user, so a default must not fill it back in. Applying a
 * filter with no date range and reopening the dialog would otherwise add the default range
 * back. Every filter the dialog applies carries at least its sort order, so an applied
 * filter is never empty (see `useChargesFilter`).
 *
 * Nulls are stripped before validation, since they would fail the form schema's
 * `.optional()` fields. An invalid filter (a stale or hand-edited link) falls back to the
 * defaults rather than opening the dialog showing an error the user never caused.
 */
export function filterToFormValues(
  filter: ChargeFilter,
  defaults: ChargeFilterFormValues,
): ChargeFilterFormValues {
  if (isObjectEmpty(filter)) {
    return defaults;
  }

  const provided = Object.fromEntries(
    Object.entries(filter).filter(([, value]) => value != null),
  ) as Partial<ChargeFilterFormValues>;

  const parsed = chargeFilterFormSchema.safeParse({ ...buildEmptyFormValues(), ...provided });
  return parsed.success ? parsed.data : defaults;
}

/**
 * Maps form values back to the GraphQL input.
 *
 * `isObjectEmpty` (used by `encodeFilters` and the active-filter count) treats any
 * defined value as active, so every "unset" state has to collapse to `undefined`:
 * empty strings, empty arrays, `false` switches, and `chargesType: ALL` — which is the
 * absence of a constraint, not a constraint. Leaving any of them in would light up the
 * trigger badge and write a pointless `?chargesFilters=` into the URL.
 */
export function formValuesToFilter(values: ChargeFilterFormValues): ChargeFilter {
  const trim = (text?: string): string | undefined => text?.trim() || undefined;
  const list = (values_?: string[]): string[] | undefined =>
    values_ && values_.length > 0 ? values_ : undefined;
  const flag = (value?: boolean): boolean | undefined => value || undefined;

  return {
    fromAnyDate: values.fromAnyDate as TimelessDateString | undefined,
    toAnyDate: values.toAnyDate as TimelessDateString | undefined,

    byOwners: list(values.byOwners),
    byBusinesses: list(values.byBusinesses),
    excludedBusinesses: list(values.excludedBusinesses),
    byFinancialAccounts: list(values.byFinancialAccounts),
    excludedFinancialAccounts: list(values.excludedFinancialAccounts),
    byTags: list(values.byTags),
    excludedTags: list(values.excludedTags),
    byBusinessTrips: list(values.byBusinessTrips),
    byTripTravellers: list(values.byTripTravellers),

    chargesType:
      values.chargesType && values.chargesType !== ChargeFilterType.All
        ? values.chargesType
        : undefined,
    byChargeTypes: list(values.byChargeTypes) as ChargeType[] | undefined,
    accountantStatus: list(values.accountantStatus) as AccountantStatus[] | undefined,

    freeText: trim(values.freeText),
    excludedFreeText: trim(values.excludedFreeText),

    withoutInvoice: flag(values.withoutInvoice),
    withoutReceipt: flag(values.withoutReceipt),
    withPaymentsAwaitingReceipt: flag(values.withPaymentsAwaitingReceipt),
    withoutDocuments: flag(values.withoutDocuments),
    withoutTransactions: flag(values.withoutTransactions),
    withoutLedger: flag(values.withoutLedger),
    withoutTags: flag(values.withoutTags),
    withOpenDocuments: flag(values.withOpenDocuments),
    withOpenIssues: flag(values.withOpenIssues),
    withMissingCounterparty: flag(values.withMissingCounterparty),
    withIncompleteTransfers: flag(values.withIncompleteTransfers),
    unbalanced: flag(values.unbalanced),
    missingInfo: list(values.missingInfo) as MissingChargeInfo[] | undefined,

    sortBy: values.sortBy,
  };
}
