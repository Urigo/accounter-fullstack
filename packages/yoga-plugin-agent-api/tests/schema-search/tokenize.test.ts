import { describe, expect, it } from 'vitest';
import { splitIdentifier, stem, tokenize } from '../../src/schema-search/tokenize.js';

describe('splitIdentifier', () => {
  it.each([
    ['allCharges', ['all', 'Charges']],
    ['ChargeFilter', ['Charge', 'Filter']],
    ['tax_category', ['tax', 'category']],
    ['MISSING_INFO', ['MISSING', 'INFO']],
    ['VATReport', ['VAT', 'Report']],
    ['parseHTTPResponse', ['parse', 'HTTP', 'Response']],
    ['ChargeID', ['Charge', 'ID']],
    ['UUID', ['UUID']],
    ['pcn874', ['pcn', '874']],
    ['Shaam6111Report', ['Shaam', '6111', 'Report']],
    ['option01', ['option', '01']],
    ['a1b2', ['a', '1', 'b', '2']],
    ['__typename', ['typename']],
    ['Query.allCharges', ['Query', 'all', 'Charges']],
    ['e-mail address', ['e', 'mail', 'address']],
    ['id', ['id']],
  ])('splits %s', (identifier, words) => {
    expect(splitIdentifier(identifier)).toEqual(words);
  });

  it('returns nothing for an empty string or one with no letters or digits', () => {
    expect(splitIdentifier('')).toEqual([]);
    expect(splitIdentifier('_')).toEqual([]);
    expect(splitIdentifier(' .-! ')).toEqual([]);
  });

  it('keeps words in other scripts whole', () => {
    expect(splitIdentifier('חשבונית_מס')).toEqual(['חשבונית', 'מס']);
    expect(splitIdentifier('Überweisung')).toEqual(['Überweisung']);
  });
});

describe('stem', () => {
  it.each([
    ['charge', 'charges'],
    ['document', 'documents'],
    ['business', 'businesses'],
    ['salary', 'salaries'],
    ['category', 'categories'],
    ['currency', 'currencies'],
    ['country', 'countries'],
    ['entry', 'entries'],
    ['tax', 'taxes'],
    ['match', 'matches'],
    ['address', 'addresses'],
    ['status', 'statuses'],
    ['bonus', 'bonuses'],
    ['invoice', 'invoices'],
    ['employee', 'employees'],
    ['balance', 'balances'],
    ['expense', 'expenses'],
    ['transaction', 'transactions'],
    ['trip', 'trips'],
    ['rate', 'rates'],
    ['date', 'dates'],
    ['fee', 'fees'],
    ['card', 'cards'],
  ])('gives %s and %s the same stem', (singular, plural) => {
    expect(stem(plural)).toBe(stem(singular));
  });

  it.each([
    ['miss', ['missing', 'missed', 'misses']],
    ['match', ['matching', 'matched']],
    ['tag', ['tagging', 'tagged']],
    ['update', ['updating', 'updated', 'updates']],
    ['merge', ['merging', 'merged', 'merges']],
    ['upload', ['uploading', 'uploaded', 'uploads']],
    ['charge', ['charging', 'charged']],
    ['create', ['creating', 'created', 'creates']],
    ['filter', ['filtering', 'filtered', 'filters']],
    ['bill', ['billing', 'billed', 'bills']],
    ['run', ['running', 'runs']],
    ['issue', ['issuing', 'issued', 'issues']],
    ['process', ['processing', 'processed', 'processes']],
    ['invoice', ['invoicing', 'invoiced']],
  ])('gives %s and its inflections the same stem', (base, inflections) => {
    for (const inflection of inflections) {
      expect(stem(inflection), inflection).toBe(stem(base));
    }
  });

  it('leaves words that only look like plurals alone', () => {
    expect(stem('status')).toBe('status');
    expect(stem('business')).toBe('business');
    expect(stem('analysis')).toBe('analysis');
    expect(stem('address')).toBe('address');
  });

  it('does not eat short words', () => {
    for (const word of [
      'vat',
      'tax',
      'id',
      'ids',
      'fee',
      'bus',
      'gas',
      'end',
      'red',
      'date',
      'ring',
    ]) {
      expect(stem(word)).toBe(word);
    }
    expect(stem('need')).toBe('need');
    expect(stem('king')).toBe('king');
    expect(stem('thing')).toBe('thing');
  });

  it('passes anything that is not a lower-case ASCII word through unchanged', () => {
    for (const word of ['VAT', 'Charges', 'חשבוניות', 'pcn874', 'überweisungen', '2024', '']) {
      expect(stem(word)).toBe(word);
    }
  });

  it('is stable: stemming a stem of a plural or an inflection changes nothing more', () => {
    for (const word of ['charges', 'businesses', 'salaries', 'missing', 'tagged', 'invoices']) {
      expect(stem(stem(word))).toBe(stem(word));
    }
  });
});

describe('tokenize', () => {
  it('drops stopwords and stems what is left', () => {
    expect(tokenize('get all the charges')).toEqual(['charg']);
    expect(tokenize('list my businesses')).toEqual(['business']);
    expect(tokenize('show me what is missing')).toEqual(['miss']);
  });

  it('adds an identifier whole and lower-cased, before its words', () => {
    expect(tokenize('allCharges')).toEqual(['allcharges', 'charg']);
    expect(tokenize('tax_category')).toEqual(['taxcategory', 'tax', 'category']);
    expect(tokenize('MISSING_INFO')).toEqual(['missinginfo', 'miss', 'info']);
    expect(tokenize('VATReport pcn874')).toEqual([
      'vatreport',
      'vat',
      'report',
      'pcn874',
      'pcn',
      '874',
    ]);
  });

  it('gives a single word once, not twice', () => {
    expect(tokenize('charge')).toEqual(['charg']);
    expect(tokenize('UUID')).toEqual(['uuid']);
  });

  it('gives the same terms for a name however it is written', () => {
    const terms = (text: string) => new Set(tokenize(text));
    expect(terms('missingInfo')).toEqual(terms('MISSING_INFO'));
    expect(terms('missingInfo')).toEqual(terms('missing_info'));
    expect(terms('MissingInfo')).toEqual(terms('missingInfo'));
    // Written as two words there is no identifier to add whole.
    expect([...terms('missing info')]).toEqual(['miss', 'info']);
  });

  it('makes an intent meet a schema name', () => {
    const intent = tokenize('charges with missing invoices');
    expect(intent).toEqual(['charg', 'miss', 'invoic']);
    expect(tokenize('missingInfo')).toContain('miss');
    expect(tokenize('Invoice')).toContain('invoic');
    expect(tokenize('allCharges')).toContain('charg');
  });

  it('splits on punctuation and coordinates', () => {
    expect(tokenize('Query.allCharges')).toEqual(['query', 'allcharges', 'charg']);
    expect(tokenize('salary, payroll; funds!')).toEqual(['salary', 'payroll', 'fund']);
  });

  it('keeps words in other scripts, and digits', () => {
    expect(tokenize('חשבוניות מס 2024')).toEqual(['חשבוניות', 'מס', '2024']);
  });

  it('returns nothing for text with no words', () => {
    expect(tokenize('')).toEqual([]);
    expect(tokenize('   ')).toEqual([]);
    expect(tokenize('_ - ... ?')).toEqual([]);
    expect(tokenize('the of and')).toEqual([]);
  });

  it('is deterministic', () => {
    const text = "update a charge's tags and its VATReport for pcn874";
    expect(tokenize(text)).toEqual(tokenize(text));
  });

  // Design questions, left as they are in the source. Each is a word the tokenizer turns into
  // terms that the other side of a search does not produce.

  it('finds an identifier ending in "IDs" by the word "ids"', () => {
    // Without a rule of its own, the acronym rule takes "Ds" for a new word (charges/By/I/Ds), and
    // the lower-case "ids" of an intent never meets `chargeIDs`, `businessIDs`, `chargesByIDs`.
    expect(splitIdentifier('chargesByIDs')).toEqual(['charges', 'By', 'Ids']);
    expect(tokenize('chargesByIDs')).toEqual(expect.arrayContaining(tokenize('ids')));
  });

  it("does not turn a possessive into a term of its own: charge's", () => {
    // "charge's" gives ["charg", "s"]. The stray "s" matches nothing, and so lowers the share of
    // the query every document covers.
    expect(tokenize("update a charge's tags")).toEqual(['updat', 'charg', 'tag']);
  });
});
