import { describe, expect, it } from 'vitest';
import { cumulativeNetByYearlyClassification } from '../../../reports/helpers/shaam6111.helper.js';
import {
  ClassificationTimeline,
  planFieldChange,
  valueAt,
  type PastValue,
} from '../classification-history.helper.js';

/** Applies a plan to the past values, as the provider does to the stored rows. */
function apply<T>(past: PastValue<T>[], plan: ReturnType<typeof planFieldChange<T>>) {
  if (!plan) {
    return past;
  }
  const kept = past.filter(row => plan.deleteFrom == null || row.untilYear < plan.deleteFrom);
  return [...kept, ...(plan.insert ? [plan.insert] : [])].sort((a, b) => a.untilYear - b.untilYear);
}

describe('valueAt', () => {
  const past = [
    { untilYear: 2022, value: 100 },
    { untilYear: 2024, value: 200 },
  ];

  it('reads the value that held in the tax year, and the current one after the last past value', () => {
    expect(valueAt(past, 300, 2020)).toBe(100);
    expect(valueAt(past, 300, 2022)).toBe(100);
    expect(valueAt(past, 300, 2023)).toBe(200);
    expect(valueAt(past, 300, 2024)).toBe(200);
    expect(valueAt(past, 300, 2025)).toBe(300);
    expect(valueAt([], 300, 1990)).toBe(300);
  });
});

describe('planFieldChange', () => {
  it('changes nothing when the current value is sent again with no year, whatever the past', () => {
    expect(planFieldChange([{ untilYear: 2024, value: 100 }], 200, 200, null)).toBeNull();
  });

  it('with no year, replaces every year', () => {
    const past = [{ untilYear: 2024, value: 100 }];
    const plan = planFieldChange(past, 200, 300, null);

    expect(apply(past, plan)).toEqual([]);
    expect(plan?.firstChangedYear ?? 0).toBe(0);
  });

  it('with a year, keeps the value the earlier years had', () => {
    const plan = planFieldChange<number>([], 100, 200, 2025);

    expect(apply([], plan)).toEqual([{ untilYear: 2024, value: 100 }]);
    expect(plan?.firstChangedYear).toBe(2025);
  });

  it('is undone by setting the earlier value back from the same year', () => {
    const past = [{ untilYear: 2024, value: 100 }];

    expect(apply(past, planFieldChange(past, 200, 100, 2025))).toEqual([]);
  });

  it('drops the periods a new change overrides and keeps the ones before it', () => {
    const past = [
      { untilYear: 2022, value: 100 },
      { untilYear: 2024, value: 200 },
    ];
    // 300 from 2024 on: 2023 keeps 200, 2024 no longer does
    const after = apply(past, planFieldChange(past, 250, 300, 2024));

    expect(after).toEqual([
      { untilYear: 2022, value: 100 },
      { untilYear: 2023, value: 200 },
    ]);
    expect([2022, 2023, 2024, 2030].map(year => valueAt(after, 300, year))).toEqual([
      100, 200, 300, 300,
    ]);
  });

  it('changes nothing when every year from the given one already has the value', () => {
    expect(planFieldChange([{ untilYear: 2024, value: 100 }], 200, 200, 2025)).toBeNull();
  });
});

const entity = (id: string, sort_code: number, irs_code: number | null = null) => ({
  id,
  name: id,
  sort_code,
  irs_code,
});

describe('ClassificationTimeline', () => {
  const timeline = new ClassificationTimeline(
    [{ financial_entity_id: 'a', field: 'SORT_CODE', until_year: 2024, int_value: 100, bool_value: null }],
    [
      {
        owner_id: 'owner',
        sort_code_key: 200,
        field: 'TAX_TREATMENT',
        until_year: 2023,
        tax_treatment: 'RESERVES',
        int_value: null,
      },
    ],
  );

  it('gives an entity the sort code of the tax year and leaves the others as they are', () => {
    const a = entity('a', 200);
    const b = entity('b', 300);

    expect(timeline.entityAt(a, 2024).sort_code).toBe(100);
    expect(timeline.entityAt(a, 2025)).toBe(a);
    expect(timeline.entityAt(b, 2020)).toBe(b);
  });

  it('gives a sort code the tax treatment of the tax year', () => {
    const sortCodes = [{ key: 200, owner_id: 'owner', tax_treatment: null, default_irs_code: null }];

    expect(timeline.sortCodesAt(sortCodes, 2023)[0].tax_treatment).toBe('RESERVES');
    expect(timeline.sortCodesAt(sortCodes, 2024)[0].tax_treatment).toBeNull();
  });

  it('returns the dictionary itself when nothing has a history', () => {
    const byId = new Map([['a', entity('a', 200)]]);

    expect(new ClassificationTimeline().entitiesByIdAt(byId, 2020)).toBe(byId);
  });
});

describe('reports of books with a dated change', () => {
  it('cumulativeNetByYearlyClassification keeps past profit and loss and moves a balance to its new line', () => {
    // 6010 is a profit and loss line; 7100 and 7200 are balance sheet lines
    const record = (creditEntity: string, amount: number) => ({
      credit_entity1: creditEntity,
      credit_entity2: null,
      debit_entity1: null,
      debit_entity2: null,
      credit_local_amount1: String(amount),
      credit_local_amount2: null,
      debit_local_amount1: null,
      debit_local_amount2: null,
    });
    const codes2024 = new Map([
      ['income', 1010],
      ['account', 7100],
    ]);
    const codes2025 = new Map([
      ['income', 7200],
      ['account', 7200],
    ]);
    const { net, irsCodes } = cumulativeNetByYearlyClassification(
      new Map([
        [2024, [record('income', 100), record('account', 10)]],
        [2025, [record('income', 50), record('account', 5)]],
      ]),
      codes2025,
      year => (year <= 2024 ? codes2024 : codes2025),
    );

    const byCode = new Map<number, number>();
    for (const [key, amount] of net) {
      const code = irsCodes.get(key)!;
      byCode.set(code, (byCode.get(code) ?? 0) + amount);
    }
    // what was income in 2024 stays income; the account's whole balance is on its 2025 line
    expect(Object.fromEntries(byCode)).toEqual({ 1010: 100, 7200: 65 });
  });
});
