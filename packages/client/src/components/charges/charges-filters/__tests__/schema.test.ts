import { describe, expect, it } from 'vitest';
import { decodeFilters, encodeFilters, normalizeFilter } from '@/router/routes.js';
import {
  AccountantStatus,
  ChargeFilterType,
  ChargeSortByField,
  ChargeType,
  MissingChargeInfo,
} from '../../../../gql/graphql.js';
import { buildDefaultFormValues, buildEmptyFormValues } from '../constants.js';
import { countActiveFilters, countCompleteness, countEntities } from '../counts.js';
import {
  chargeFilterFormSchema,
  chargeFilterUrlSchema,
  filterToFormValues,
  formValuesToFilter,
  type ChargeFilterFormValues,
} from '../schema.js';

const defaults = buildDefaultFormValues({ adminBusinessId: 'owner-1', withDefaultDateRange: true });

describe('chargeFilterFormSchema', () => {
  /**
   * codegen emits enums with `enumsAsConst`, i.e. plain objects rather than TS native
   * enums. zod 4's `z.enum()` accepts those directly (`z.nativeEnum` is the deprecated
   * spelling), so these assert the schema really validates rather than passing
   * everything through.
   */
  it('accepts the generated enum objects and rejects values outside them', () => {
    const base = buildEmptyFormValues();

    expect(
      chargeFilterFormSchema.safeParse({
        ...base,
        chargesType: ChargeFilterType.Income,
        byChargeTypes: [ChargeType.BankDeposit],
        accountantStatus: [AccountantStatus.Approved],
        sortBy: { field: ChargeSortByField.Amount, asc: true },
      }).success,
    ).toBe(true);

    expect(chargeFilterFormSchema.safeParse({ ...base, chargesType: 'BOGUS' }).success).toBe(false);
    expect(chargeFilterFormSchema.safeParse({ ...base, byChargeTypes: ['NOPE'] }).success).toBe(
      false,
    );
    expect(
      chargeFilterFormSchema.safeParse({ ...base, sortBy: { field: 'NOPE', asc: true } }).success,
    ).toBe(false);
  });

  it('rejects malformed dates and an inverted range', () => {
    const base = buildEmptyFormValues();
    expect(chargeFilterFormSchema.safeParse({ ...base, fromAnyDate: '01/02/2024' }).success).toBe(
      false,
    );
    expect(
      chargeFilterFormSchema.safeParse({
        ...base,
        fromAnyDate: '2024-05-01',
        toAnyDate: '2024-04-01',
      }).success,
    ).toBe(false);
  });

  it('rejects a single-character free text but allows two or none', () => {
    const base = buildEmptyFormValues();
    expect(chargeFilterFormSchema.safeParse({ ...base, freeText: 'a' }).success).toBe(false);
    expect(chargeFilterFormSchema.safeParse({ ...base, freeText: 'ab' }).success).toBe(true);
    expect(chargeFilterFormSchema.safeParse({ ...base, freeText: undefined }).success).toBe(true);
  });
});

describe('filterToFormValues', () => {
  it('seeds a fresh filter with the defaults', () => {
    expect(filterToFormValues({}, defaults)).toEqual(defaults);
    // Unset values are no filter either.
    expect(filterToFormValues({ byOwners: null, fromAnyDate: null }, defaults)).toEqual(defaults);
  });

  it('seeds a fresh filter without a date range where the screen has none', () => {
    const unbounded = buildDefaultFormValues({
      adminBusinessId: 'owner-1',
      withDefaultDateRange: false,
    });
    const values = filterToFormValues({}, unbounded);
    expect(values.fromAnyDate).toBeUndefined();
    expect(values.toAnyDate).toBeUndefined();
    expect(values.byOwners).toEqual(['owner-1']);
  });

  it('does not add the default date range or owner back to an applied filter', () => {
    // The user cleared the dates and the owner, then applied: only the sort order is left.
    const values = filterToFormValues(
      { freeText: 'coffee', sortBy: { field: ChargeSortByField.Date, asc: false } },
      defaults,
    );
    expect(values.fromAnyDate).toBeUndefined();
    expect(values.toAnyDate).toBeUndefined();
    expect(values.byOwners).toBeUndefined();
    expect(values).toEqual({ ...buildEmptyFormValues(), freeText: 'coffee' });
  });

  it('opens a cleared filter ("Clear all", then Apply) cleared', () => {
    const applied = normalizeFilter(formValuesToFilter(buildEmptyFormValues()));
    expect(applied).not.toEqual({});
    expect(filterToFormValues(applied, defaults)).toEqual(buildEmptyFormValues());
  });

  it('keeps an applied date range and owner', () => {
    const values = filterToFormValues(
      {
        byOwners: ['owner-2'],
        fromAnyDate: '2024-01-01',
        toAnyDate: '2024-12-31',
        sortBy: { field: ChargeSortByField.Amount, asc: true },
      },
      defaults,
    );
    expect(values).toEqual({
      ...buildEmptyFormValues(),
      byOwners: ['owner-2'],
      fromAnyDate: '2024-01-01',
      toAnyDate: '2024-12-31',
      sortBy: { field: ChargeSortByField.Amount, asc: true },
    });
  });

  it('keeps a cleared date range and owner through the URL (reload, shared link)', () => {
    const OWNER = '0a7c6c3e-1111-4f1a-9a55-1b2c3d4e5f60';
    const applied = normalizeFilter(
      formValuesToFilter({
        ...buildDefaultFormValues({ adminBusinessId: OWNER, withDefaultDateRange: true }),
        fromAnyDate: undefined,
        toAnyDate: undefined,
        byOwners: [],
        withoutInvoice: true,
      }),
    );
    const reloaded = decodeFilters(encodeFilters(applied), chargeFilterUrlSchema);

    const values = filterToFormValues(
      reloaded,
      buildDefaultFormValues({ adminBusinessId: OWNER, withDefaultDateRange: true }),
    );
    expect(values).toEqual({ ...buildEmptyFormValues(), withoutInvoice: true });
  });

  it('ignores nulls rather than failing validation on them', () => {
    // A filter can carry explicit nulls (the generated type allows them); the form schema's
    // `.optional()` fields would reject them and drop the whole filter.
    const values = filterToFormValues(
      { byOwners: null, fromAnyDate: null, freeText: 'coffee' },
      defaults,
    );
    expect(values).toEqual({ ...buildEmptyFormValues(), freeText: 'coffee' });
  });

  it('falls back to the defaults when the stored filter is structurally invalid', () => {
    const values = filterToFormValues(
      { chargesType: 'NOT_A_TYPE' } as never,
      defaults,
    );
    expect(values).toEqual(defaults);
  });

  it('keeps a value the option list no longer offers, so chips can still remove it', () => {
    const values = filterToFormValues({ byOwners: ['retired-owner'] }, defaults);
    expect(values.byOwners).toEqual(['retired-owner']);
  });
});

describe('formValuesToFilter', () => {
  const base = buildEmptyFormValues();

  it('drops empty arrays, blank text and false switches', () => {
    // isObjectEmpty treats any defined value as an active filter, so anything "unset"
    // has to collapse to undefined or the trigger badge lights up over nothing.
    const filter = formValuesToFilter({
      ...base,
      byBusinesses: [],
      excludedTags: [],
      freeText: '   ',
      withoutInvoice: false,
    });
    expect(filter.byBusinesses).toBeUndefined();
    expect(filter.excludedTags).toBeUndefined();
    expect(filter.freeText).toBeUndefined();
    expect(filter.withoutInvoice).toBeUndefined();
  });

  it('treats chargesType ALL as no constraint', () => {
    expect(formValuesToFilter({ ...base, chargesType: ChargeFilterType.All }).chargesType).toBeUndefined();
    expect(formValuesToFilter({ ...base, chargesType: ChargeFilterType.Income }).chargesType).toBe(
      ChargeFilterType.Income,
    );
  });

  it('trims free text and carries both include and exclude sides', () => {
    const filter = formValuesToFilter({
      ...base,
      freeText: '  invoice  ',
      excludedFreeText: '  refund  ',
    });
    expect(filter.freeText).toBe('invoice');
    expect(filter.excludedFreeText).toBe('refund');
  });

  it('round-trips the excluded entity lists', () => {
    const values: ChargeFilterFormValues = {
      ...base,
      byBusinesses: ['keep'],
      excludedBusinesses: ['drop'],
      excludedFinancialAccounts: ['acct'],
      excludedTags: ['tag'],
    };
    const filter = formValuesToFilter(values);
    expect(filter.byBusinesses).toEqual(['keep']);
    expect(filter.excludedBusinesses).toEqual(['drop']);
    expect(filter.excludedFinancialAccounts).toEqual(['acct']);
    expect(filter.excludedTags).toEqual(['tag']);
  });

  it('carries the missing-info reasons and drops an empty selection', () => {
    expect(
      formValuesToFilter({
        ...base,
        missingInfo: [MissingChargeInfo.Documents, MissingChargeInfo.Vat],
      }).missingInfo,
    ).toEqual([MissingChargeInfo.Documents, MissingChargeInfo.Vat]);
    expect(formValuesToFilter({ ...base, missingInfo: [] }).missingInfo).toBeUndefined();
  });

  it('carries "with open issues" and drops it when switched off', () => {
    expect(formValuesToFilter({ ...base, withOpenIssues: true }).withOpenIssues).toBe(true);
    expect(formValuesToFilter({ ...base, withOpenIssues: false }).withOpenIssues).toBeUndefined();
  });

  it('rejects a missing-info value outside the enum', () => {
    expect(chargeFilterFormSchema.safeParse({ ...base, missingInfo: ['NOPE'] }).success).toBe(
      false,
    );
  });
});

describe('counts', () => {
  it('does not count sorting, so a sort-only filter reads as inactive', () => {
    expect(countActiveFilters(buildEmptyFormValues())).toBe(0);
  });

  it('counts included and excluded entities alike', () => {
    expect(
      countEntities({ byBusinesses: ['a', 'b'], excludedBusinesses: ['c'], excludedTags: ['d'] }),
    ).toBe(4);
  });

  it('counts each missing-info reason as a completeness filter', () => {
    expect(
      countCompleteness({ missingInfo: [MissingChargeInfo.Tags, MissingChargeInfo.Description] }),
    ).toBe(2);
    expect(countActiveFilters({ missingInfo: [MissingChargeInfo.Tags] })).toBe(1);
  });

  it('counts "with open issues" as a completeness filter', () => {
    expect(countCompleteness({ withOpenIssues: true, withOpenDocuments: true })).toBe(2);
    expect(countActiveFilters({ withOpenIssues: true })).toBe(1);
    expect(countActiveFilters({ withOpenIssues: null })).toBe(0);
  });

  it('tolerates the generated filter shape, where every field may be null', () => {
    expect(countActiveFilters({ byBusinesses: null, freeText: null, withoutInvoice: null })).toBe(0);
  });
});

describe('chargeFilterUrlSchema', () => {
  // The server types every id here as a UUID, so the URL schema does too.
  const OWNER = '0a7c6c3e-1111-4f1a-9a55-1b2c3d4e5f60';
  const BUSINESS = '0a7c6c3e-2222-4f1a-9a55-1b2c3d4e5f60';
  const TRIP = '0a7c6c3e-3333-4f1a-9a55-1b2c3d4e5f60';

  const decode = (filter: Record<string, unknown>) =>
    decodeFilters(encodeFilters(filter), chargeFilterUrlSchema);

  it('reads back the links other screens build (annual audit step 1)', () => {
    const link = {
      byOwners: [OWNER],
      fromAnyDate: '2025-01-01',
      toAnyDate: '2025-12-31',
      accountantStatus: [AccountantStatus.Pending, AccountantStatus.Unapproved],
      sortBy: { field: ChargeSortByField.Date, asc: false },
    };
    expect(decode(link)).toEqual(link);
  });

  it('round-trips every field the form applies', () => {
    const filter = formValuesToFilter({
      ...buildDefaultFormValues({ adminBusinessId: OWNER, withDefaultDateRange: true }),
      byBusinesses: [BUSINESS],
      excludedTags: ['tag-1'],
      chargesType: ChargeFilterType.Expense,
      byChargeTypes: [ChargeType.Common],
      freeText: 'coffee',
      withoutInvoice: true,
      withOpenIssues: true,
      missingInfo: [MissingChargeInfo.Counterparty, MissingChargeInfo.TaxCategory],
    });
    expect(filter.withOpenIssues).toBe(true);
    expect(decode(filter)).toEqual(
      Object.fromEntries(Object.entries(filter).filter(([, value]) => value !== undefined)),
    );
  });

  it('reopens a reloaded "with open issues" filter with the switch on', () => {
    const applied = normalizeFilter(
      formValuesToFilter({ ...buildEmptyFormValues(), withOpenIssues: true }),
    );
    const reloaded = decode(applied);
    expect(reloaded.withOpenIssues).toBe(true);
    expect(filterToFormValues(reloaded, defaults)).toEqual({
      ...buildEmptyFormValues(),
      withOpenIssues: true,
    });
  });

  it('falls back to no filter on a "with open issues" that is not a boolean', () => {
    // The other fields of the link go too: an unknown key would be stripped instead.
    expect(decode({ freeText: 'coffee', withOpenIssues: 'yes' })).toEqual({});
  });

  it('keeps the fields the form does not edit', () => {
    const filter = { fromDate: '2025-01-01', toDate: '2025-02-01', businessTrip: TRIP };
    expect(decode(filter)).toEqual(filter);
  });

  it('drops nulls, and accepts a sort without a direction', () => {
    expect(decode({ freeText: null, sortBy: { field: ChargeSortByField.Date } })).toEqual({
      sortBy: { field: ChargeSortByField.Date },
    });
  });

  it('falls back to no filter on a value the server would reject', () => {
    expect(decode({ fromAnyDate: '2025-13-01' })).toEqual({});
    expect(decode({ chargesType: 'SIDEWAYS' })).toEqual({});
    expect(decode({ accountantStatus: ['MAYBE'] })).toEqual({});
    expect(decode({ byOwners: OWNER })).toEqual({});
    expect(decode({ byOwners: ['owner-1'] })).toEqual({});
    expect(decode({ excludedBusinesses: [BUSINESS, 'not-a-uuid'] })).toEqual({});
    expect(decode({ businessTrip: 'trip-1' })).toEqual({});
    expect(decode({ sortBy: { field: 'COLOR' } })).toEqual({});
  });

  it('takes tags as plain strings, as the server does', () => {
    expect(decode({ byTags: ['tag-1'], excludedTags: ['tag-2'] })).toEqual({
      byTags: ['tag-1'],
      excludedTags: ['tag-2'],
    });
  });

  it('does not apply the form-only rules', () => {
    // A one-letter search or an inverted range is a hint in the form, not an invalid filter.
    const filter = { freeText: 'x', fromAnyDate: '2025-12-31', toAnyDate: '2025-01-01' };
    expect(decode(filter)).toEqual(filter);
  });
});
