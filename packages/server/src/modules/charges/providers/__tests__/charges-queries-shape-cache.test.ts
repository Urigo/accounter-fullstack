import { describe, expect, it } from 'vitest';
import {
  chargesListQuery,
  chargesListSql,
  similarChargesQuery,
  similarChargesSql,
  type ChargesListFilters,
  type SimilarChargesFilters,
} from '../charges.queries.js';
import { sqlBuilder } from '../typeorm.js';

/*
 * The list and similar-charges queries are compiled once per shape and reused with other values
 * (`compileByShape`). These check that a reused compilation binds exactly what compiling the same
 * filters from scratch would: same text, same values in the same order.
 */

const UUIDS = [
  '00000000-0000-0000-0000-000000000001',
  '00000000-0000-0000-0000-000000000002',
  '00000000-0000-0000-0000-000000000003',
];

// A small deterministic PRNG, so a failure reproduces.
function random(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return state / 2_147_483_648;
  };
}

type Choose = <T>(options: readonly T[]) => T;

function listFilters(pick: Choose): ChargesListFilters {
  const ids = () => pick([null, UUIDS.slice(0, 1), UUIDS.slice(0, 2), UUIDS]);
  const text = () => pick([null, '', 'coffee', '1234']);
  const date = () => pick([null, '', '2024-01-01', '2025-06-30']);
  const flag = () => pick([false, true]);
  const freeText = text();
  const excludedFreeText = text();
  return {
    IDs: ids(),
    ownerIds: ids(),
    freeText,
    freeTextNumeric: freeText === '1234' ? pick([null, '1234']) : null,
    excludedFreeText,
    excludedFreeTextNumeric: excludedFreeText === '1234' ? pick([null, '1234']) : null,
    businessIds: ids(),
    excludedBusinessIds: ids(),
    tags: ids(),
    excludedTags: ids(),
    accountIds: ids(),
    excludedAccountIds: ids(),
    businessTripIds: ids(),
    accountantStatuses: pick([null, ['APPROVED'], ['PENDING', 'UNAPPROVED']]),
    fromDate: date(),
    toDate: date(),
    fromAnyDate: date(),
    toAnyDate: date(),
    chargeType: pick(['ALL', 'INCOME', 'EXPENSE', 'OTHER']),
    type: pick([null, 'COMMON', 'PAYROLL']),
    withoutInvoice: flag(),
    withoutReceipt: flag(),
    withoutDocuments: flag(),
    withoutTransactions: flag(),
    withOpenDocuments: flag(),
    withoutLedger: flag(),
    withoutTags: flag(),
    withMissingCounterparty: flag(),
    missingInfo: pick([null, ['TAGS'], ['TAGS', 'DOCUMENTS']]),
    dividendPaymentBusinessIds: UUIDS.slice(1),
    sort: pick([
      null,
      { column: 'event_date', asc: false },
      { column: 'event_amount', asc: true },
      { column: 'abs_event_amount', asc: false },
    ]),
    limit: pick([null, 10, '25']),
    offset: pick([null, 0, 50]),
  };
}

function similarFilters(pick: Choose): SimilarChargesFilters {
  return {
    ownerId: pick([null, UUIDS[0]]),
    businessId: pick([null, UUIDS[1]]),
    businessArray: pick([null, UUIDS.slice(1), UUIDS]),
    withMissingTags: pick([false, true]),
    withMissingDescription: pick([false, true]),
    tagsDifferentThan: pick([null, [], UUIDS.slice(0, 2)]),
    descriptionDifferentThan: pick([null, '', 'rent']),
  };
}

/** Builds and compiles from scratch, as `getQueryAndParameters()` does, plus the list's paging. */
function fresh(
  query: ReturnType<typeof chargesListQuery>,
  paging?: Pick<ChargesListFilters, 'limit' | 'offset'>,
) {
  const tail = paging ? ' LIMIT :limit OFFSET :offset' : '';
  return query.connection.driver.escapeQueryWithParameters(query.getQuery() + tail, {
    ...query.getParameters(),
    ...paging,
  });
}

describe('charges queries compiled once per shape', () => {
  it('binds the list filters as a fresh compilation would', async () => {
    const q = await sqlBuilder();
    const next = random(1);
    const pick: Choose = options => options[Math.floor(next() * options.length)];
    for (let i = 0; i < 400; i++) {
      const filters = listFilters(pick);
      const { limit, offset } = filters;
      expect(chargesListSql(q, filters)).toEqual(
        fresh(chargesListQuery(q, filters), { limit, offset }),
      );
    }
  });

  it('reuses one compilation across values of the same shape', async () => {
    const q = await sqlBuilder();
    const base = listFilters(() => null as never);
    const a = { ...base, chargeType: 'ALL', ownerIds: UUIDS.slice(0, 1), freeText: 'coffee' };
    const b = { ...base, chargeType: 'ALL', ownerIds: UUIDS, freeText: 'tea', limit: 5 };
    const [textA] = chargesListSql(q, a);
    const [textB, valuesB] = chargesListSql(q, b);
    // Same shape, so the same compiled text; the spread list widens it to three placeholders.
    expect(textB).not.toEqual(textA);
    expect(valuesB).toEqual(['tea', ...UUIDS, 5, null]);
    expect([textB, valuesB]).toEqual(fresh(chargesListQuery(q, b), { limit: 5, offset: null }));
  });

  it('binds the similar-charges filters as a fresh compilation would', async () => {
    const q = await sqlBuilder();
    const next = random(2);
    const pick: Choose = options => options[Math.floor(next() * options.length)];
    for (let i = 0; i < 200; i++) {
      const filters = similarFilters(pick);
      expect(similarChargesSql(q, filters)).toEqual(fresh(similarChargesQuery(q, filters)));
    }
  });
});
