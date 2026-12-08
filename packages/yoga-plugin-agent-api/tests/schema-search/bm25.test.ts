import { describe, expect, it } from 'vitest';
import {
  Bm25Index,
  queryTerms,
  type Bm25Document,
  type FieldConfig,
} from '../../src/schema-search/bm25.js';

const FIELDS: Record<string, FieldConfig> = {
  name: { weight: 3, b: 0.3 },
  description: { weight: 1.5, b: 0.75 },
  context: { weight: 0.6, b: 0.5 },
};

const doc = (
  meta: string,
  fields: Record<string, string>,
  boost?: number,
): Bm25Document<string> => ({ meta, fields, boost });

const terms = (query: string) => queryTerms(query);
const names = (hits: Array<{ meta: string }>) => hits.map(hit => hit.meta);

/** Documents that do not match anything asked for here: they only make the index a realistic size. */
const filler = Array.from({ length: 12 }, (_, index) =>
  doc(`filler${index}`, { name: `unrelatedThing${index}`, description: 'Nothing of interest.' }),
);

describe('Bm25Index', () => {
  it('reports how many documents it holds', () => {
    expect(new Bm25Index(FIELDS, []).size).toBe(0);
    expect(new Bm25Index(FIELDS, filler).size).toBe(12);
  });

  it('finds a document by a word of its name, whatever the inflection', () => {
    const index = new Bm25Index(FIELDS, [...filler, doc('allCharges', { name: 'allCharges' })]);

    expect(names(index.search(terms('charge'), 5))).toEqual(['allCharges']);
    expect(names(index.search(terms('charges'), 5))).toEqual(['allCharges']);
    expect(names(index.search(terms('charging'), 5))).toEqual(['allCharges']);
  });

  it('returns nothing for a term no document has, and for no terms', () => {
    const index = new Bm25Index(FIELDS, [...filler, doc('allCharges', { name: 'allCharges' })]);

    expect(index.search(terms('salary'), 5)).toEqual([]);
    expect(index.search(new Map(), 5)).toEqual([]);
    expect(new Bm25Index<string>(FIELDS, []).search(terms('charge'), 5)).toEqual([]);
  });

  it('ranks a hit in the name over one in the description over one in the context', () => {
    const index = new Bm25Index(FIELDS, [
      ...filler,
      doc('inContext', { name: 'first', description: 'Something else.', context: 'ledger' }),
      doc('inDescription', { name: 'second', description: 'The ledger.', context: 'other' }),
      doc('inName', { name: 'ledger', description: 'Something else.', context: 'other' }),
    ]);

    expect(names(index.search(terms('ledger'), 5))).toEqual([
      'inName',
      'inDescription',
      'inContext',
    ]);
  });

  it('ranks the exact identifier first', () => {
    const index = new Bm25Index(FIELDS, [
      ...filler,
      doc('charge', { name: 'charge' }),
      doc('chargesByIDs', { name: 'chargesByIDs' }),
      doc('allCharges', { name: 'allCharges' }),
    ]);

    expect(index.search(terms('allCharges'), 5)[0]!.meta).toBe('allCharges');
    expect(index.search(terms('chargesByIDs'), 5)[0]!.meta).toBe('chargesByIDs');
  });

  it('weighs a rare word more than a common one', () => {
    const index = new Bm25Index(FIELDS, [
      ...Array.from({ length: 10 }, (_, i) => doc(`common${i}`, { name: `charge${i} report` })),
      doc('rare', { name: 'salary' }),
    ]);

    // Both documents match exactly one of the two words, in the name.
    const hits = index.search(terms('report salary'), 20);
    expect(hits[0]!.meta).toBe('rare');
    expect(hits[0]!.score).toBeGreaterThan(hits[1]!.score);
  });

  it('ranks a document covering the whole query over one repeating a single word of it', () => {
    const index = new Bm25Index(FIELDS, [
      ...filler,
      doc('repeats', {
        name: 'charges',
        description: 'Charges, charges and more charges. Charge after charge.',
      }),
      doc('covers', { name: 'chargeDocuments', description: 'Documents of a charge.' }),
    ]);

    expect(index.search(terms('charge documents'), 5)[0]!.meta).toBe('covers');
  });

  it('multiplies the score by the boost', () => {
    const index = new Bm25Index(FIELDS, [
      ...filler,
      doc('plain', { name: 'vatReport' }),
      doc('boosted', { name: 'vatReport' }, 2),
      doc('lowered', { name: 'vatReport' }, 0.5),
    ]);

    const hits = index.search(terms('vat'), 5);
    expect(names(hits)).toEqual(['boosted', 'plain', 'lowered']);
    expect(hits[0]!.score).toBeCloseTo(hits[1]!.score * 2, 10);
    expect(hits[2]!.score).toBeCloseTo(hits[1]!.score / 2, 10);
  });

  it('scales a single-term score by the weight of the term', () => {
    const index = new Bm25Index(FIELDS, [...filler, doc('vatReport', { name: 'vatReport' })]);

    const whole = index.search(new Map([['vat', 1]]), 5)[0]!.score;
    const half = index.search(new Map([['vat', 0.5]]), 5)[0]!.score;
    expect(half).toBeCloseTo(whole / 2, 10);
  });

  it('counts a synonym match for less than a match on the word itself', () => {
    const index = new Bm25Index(FIELDS, [
      ...filler,
      doc('document', { name: 'document' }),
      doc('invoice', { name: 'invoice' }),
    ]);

    const hits = index.search(queryTerms('invoice', new Map([['invoic', ['document']]])), 5);
    expect(names(hits)).toEqual(['invoice', 'document']);
  });

  it('adds the bonus of a field for a query word found in it, however common the word', () => {
    // Every document is about charges, so the word weighs next to nothing by its rarity. In a
    // name it still says what the document is.
    const about = Array.from({ length: 12 }, (_, index) =>
      doc(`report${index}`, { name: `report${index}`, description: 'A report over each charge.' }),
    );
    const named = doc('searchCharges', {
      name: 'searchCharges',
      description: 'A report over each charge.',
    });
    const withBonus: Record<string, FieldConfig> = {
      ...FIELDS,
      name: { ...FIELDS['name']!, bonus: 0.5 },
    };
    const score = (fields: Record<string, FieldConfig>, meta: string) =>
      new Bm25Index(fields, [...about, named])
        .search(terms('charge'), 20)
        .find(hit => hit.meta === meta)!.score;

    expect(score(withBonus, 'searchCharges') - score(FIELDS, 'searchCharges')).toBeCloseTo(0.5);
    // The bonus is for the field the word is in: a description gets none here.
    expect(score(withBonus, 'report0')).toBe(score(FIELDS, 'report0'));
  });

  it('counts the bonus once for a word, however often the field repeats it', () => {
    const fields: Record<string, FieldConfig> = {
      ...FIELDS,
      name: { ...FIELDS['name']!, bonus: 0.5 },
    };
    const once = new Bm25Index(FIELDS, [...filler, doc('a', { name: 'chargeList' })]);
    const onceBonus = new Bm25Index(fields, [...filler, doc('a', { name: 'chargeList' })]);
    const twice = new Bm25Index(FIELDS, [...filler, doc('a', { name: 'chargeOfCharge' })]);
    const twiceBonus = new Bm25Index(fields, [...filler, doc('a', { name: 'chargeOfCharge' })]);
    const only = (index: Bm25Index<string>) => index.search(terms('charge'), 5)[0]!.score;

    expect(only(onceBonus) - only(once)).toBeCloseTo(0.5);
    expect(only(twiceBonus) - only(twice)).toBeCloseTo(0.5);
  });

  it('prefers a short text to a long one that mentions the word as often', () => {
    const long =
      'A long description that goes on about many other things before and after it mentions ' +
      'the word salary a single time, among employees, funds, pensions, months and years.';
    const index = new Bm25Index(FIELDS, [
      ...filler,
      doc('long', { name: 'one', description: long }),
      doc('short', { name: 'two', description: 'A salary.' }),
    ]);

    expect(names(index.search(terms('salary'), 5))).toEqual(['short', 'long']);
  });

  it('returns at most `limit` hits, best first, with positive scores', () => {
    const index = new Bm25Index(
      FIELDS,
      Array.from({ length: 30 }, (_, i) =>
        doc(`d${i}`, { name: 'charge', description: 'word '.repeat(i + 1) }),
      ),
    );

    const hits = index.search(terms('charge'), 7);
    expect(hits).toHaveLength(7);
    for (let i = 1; i < hits.length; i += 1) {
      expect(hits[i - 1]!.score).toBeGreaterThanOrEqual(hits[i]!.score);
    }
    expect(hits.every(hit => hit.score > 0 && Number.isFinite(hit.score))).toBe(true);
    expect(index.search(terms('charge'), 0)).toEqual([]);
    expect(index.search(terms('charge'), 100)).toHaveLength(30);
  });

  it('keeps equal documents in the order they were added, every time', () => {
    const index = new Bm25Index(FIELDS, [
      doc('first', { name: 'ledger' }),
      doc('second', { name: 'ledger' }),
      doc('third', { name: 'ledger' }),
      ...filler,
    ]);

    const once = index.search(terms('ledger'), 5);
    expect(names(once)).toEqual(['first', 'second', 'third']);
    expect(index.search(terms('ledger'), 5)).toEqual(once);
  });

  it('ignores fields it has no configuration for, and empty ones', () => {
    const index = new Bm25Index(FIELDS, [
      ...filler,
      doc('unconfigured', { name: 'one', notes: 'salary' }),
      doc('empty', { name: 'two', description: '' }),
    ]);

    expect(index.search(terms('salary'), 5)).toEqual([]);
    expect(names(index.search(terms('two'), 5))).toEqual(['empty']);
  });

  it('returns the meta object it was given, not a copy', () => {
    const meta = { id: 1 };
    const index = new Bm25Index(FIELDS, [{ fields: { name: 'ledger' }, meta }]);

    expect(index.search(terms('ledger'), 1)[0]!.meta).toBe(meta);
  });

  it('gives finite scores when a field is empty in every document but one', () => {
    const index = new Bm25Index(FIELDS, [
      doc('a', { name: 'ledger' }),
      doc('b', { name: 'salary', context: 'ledger' }),
    ]);

    const hits = index.search(terms('ledger'), 5);
    expect(names(hits)).toEqual(['a', 'b']);
    expect(hits.every(hit => Number.isFinite(hit.score) && hit.score > 0)).toBe(true);
  });
});

describe('queryTerms', () => {
  it("gives the caller's own words the weight 1, without stopwords or repeats", () => {
    expect([...queryTerms('get all the charges, and charges with tags')]).toEqual([
      ['charg', 1],
      ['tag', 1],
    ]);
  });

  it('returns nothing for an empty query', () => {
    expect(queryTerms('').size).toBe(0);
    expect(queryTerms('the of and').size).toBe(0);
  });

  it('adds each synonym of a word at half weight, looked up by the stem', () => {
    const synonyms = new Map([['invoic', ['document']]]);

    expect([...queryTerms('missing invoices', synonyms)]).toEqual([
      ['miss', 1],
      ['invoic', 1],
      ['document', 0.5],
    ]);
  });

  it('takes the synonym weight from the caller', () => {
    const synonyms = new Map([['payroll', ['salary']]]);

    expect(queryTerms('payroll', synonyms, 0.25).get('salary')).toBe(0.25);
  });

  it('tokenizes a synonym as it tokenizes text: an identifier gives itself and its words', () => {
    const synonyms = new Map([['trip', ['businessTrip']]]);

    expect([...queryTerms('trip', synonyms)]).toEqual([
      ['trip', 1],
      ['businesstrip', 0.5],
      ['business', 0.5],
    ]);
  });

  it('never lowers a word the caller wrote to the synonym weight', () => {
    const synonyms = new Map([['invoic', ['document']]]);

    expect(queryTerms('invoice document', synonyms).get('document')).toBe(1);
    expect(queryTerms('document invoice', synonyms).get('document')).toBe(1);
  });

  it('does not expand the expansions', () => {
    const synonyms = new Map([
      ['bill', ['invoice']],
      ['invoic', ['document']],
    ]);

    expect([...queryTerms('bill', synonyms).keys()]).toEqual(['bill', 'invoic']);
  });

  it('ignores synonyms of words that are not in the query', () => {
    const synonyms = new Map([['payroll', ['salary']]]);

    expect([...queryTerms('charges', synonyms).keys()]).toEqual(['charg']);
  });
});
