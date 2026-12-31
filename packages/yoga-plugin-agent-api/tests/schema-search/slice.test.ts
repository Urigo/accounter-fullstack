import {
  buildSchema,
  isEnumType,
  isInputObjectType,
  isInterfaceType,
  isIntrospectionType,
  isObjectType,
  isUnionType,
  type GraphQLSchema,
} from 'graphql';
import { describe, expect, it } from 'vitest';
import { agentAccess } from '../../src/agent-access.js';
import { agentDirectiveOf } from '../../src/agent-directive.js';
import { buildSchemaGraph, type SchemaGraph } from '../../src/schema-search/graph.js';
import { coordinateOf } from '../../src/schema-search/schema-search.js';
import {
  buildSlice,
  type Slice,
  type SliceHit,
  type SliceOptions,
} from '../../src/schema-search/slice.js';
import {
  agentVisibility,
  buildFixtureSchema,
  HIDDEN_MUTATIONS,
  HIDDEN_ONLY_TYPES,
  UNREACHABLE_TYPES,
} from './fixture-schema.js';
import {
  allHitsOf,
  definedTypeNames,
  MISSING_QUERY_ROOT,
  pick,
  seededRandom,
  sliceProblems,
  sliceProblemsBesidesMissingQuery,
  subsetProblems,
} from './slice-checks.js';

const schema = buildFixtureSchema();
const graph = buildSchemaGraph(schema, agentVisibility(schema));

/** Fields below the roots that a slice has to do without, one for each part they can play in it. */
const CLOSED_FIELDS = [
  'Transaction.sourceDescription', // one of many
  'Employee.name', // an identity field
  'Tag.name', // the only field of its type that is not a type again
  'Money.formatted', // a small type, shown whole
  'Document.file', // a field of an interface, so of every type implementing it
  'Business.name', // an identity field its interface has too
  'Charge.ledger', // the only way to a type
  'WideReport.column01', // the first of more fields than a slice shows
];
const withClosedFields = buildSchemaGraph(
  schema,
  agentAccess(schema, { closedFields: new Set(CLOSED_FIELDS) }),
);

const field = (typeName: string, fieldName: string): SliceHit => ({
  kind: 'field',
  typeName,
  fieldName,
});
const inputField = (typeName: string, fieldName: string): SliceHit => ({
  kind: 'inputField',
  typeName,
  fieldName,
});
const enumValue = (typeName: string, valueName: string): SliceHit => ({
  kind: 'enumValue',
  typeName,
  valueName,
});
const type = (typeName: string): SliceHit => ({ kind: 'type', typeName });

function slice(hits: readonly SliceHit[], options: Partial<SliceOptions> = {}): Slice {
  return buildSlice(schema, graph, hits, { budget: 8000, ...options });
}

/** The slice as a schema, after checking that it is one. */
function built(result: Slice): GraphQLSchema {
  expect(sliceProblemsBesidesMissingQuery(result.sdl)).toEqual([]);
  return buildSchema(result.sdl);
}

function fieldNames(from: GraphQLSchema, typeName: string): string[] {
  const named = from.getType(typeName);
  if (named && (isObjectType(named) || isInterfaceType(named) || isInputObjectType(named))) {
    return Object.keys(named.getFields());
  }
  if (named && isEnumType(named)) {
    return named.getValues().map(value => value.name);
  }
  if (named && isUnionType(named)) {
    return named.getTypes().map(member => member.name);
  }
  throw new Error(`${typeName} is not in the slice, or has no members`);
}

function argNames(from: GraphQLSchema, typeName: string, fieldName: string): string[] {
  const named = from.getType(typeName);
  if (named && (isObjectType(named) || isInterfaceType(named))) {
    return named.getFields()[fieldName]!.args.map(arg => arg.name);
  }
  throw new Error(`${typeName} is not an object type of the slice`);
}

// `AccessLevel` is not hidden so much as unused: only printing `@access` gives a slice a reason
// to define it, and no property test here does that.
const HIDDEN_NAMES = [...HIDDEN_MUTATIONS, ...HIDDEN_ONLY_TYPES, ...UNREACHABLE_TYPES];
const mentions = (sdl: string, name: string) => new RegExp(`\\b${name}\\b`).test(sdl);

/**
 * Everything wrong with the slice built for `hits`, as text. The properties every slice must have,
 * whatever it was asked for:
 *
 * 1. it parses and is a valid schema document (apart from a missing `type Query`, see below);
 * 2. everything in it exists in the full schema with the same signature;
 * 3. it is within the budget, unless it holds a single hit that does not fit on its own;
 * 4. nothing hidden is in it;
 * 5. it starts from a root field, and defines nothing a root field of the slice does not lead to.
 */
function problemsOf(
  hits: readonly SliceHit[],
  options: SliceOptions,
  shown: SchemaGraph = graph,
): string[] {
  const result = buildSlice(schema, shown, hits, options);
  const problems: string[] = [];
  if ((result.sdl === '') !== (result.included.length === 0)) {
    problems.push('sdl and included disagree about whether there is a slice');
  }
  if (result.included.length + result.omitted.length !== hits.length) {
    problems.push('a hit is neither included nor omitted');
  }
  if (result.included.length) {
    const invalid = sliceProblemsBesidesMissingQuery(result.sdl);
    problems.push(...invalid);
    if (!invalid.length) {
      const sliceSchema = buildSchema(result.sdl);
      problems.push(...subsetProblems(sliceSchema, schema));
      for (const defined of Object.values(sliceSchema.getTypeMap())) {
        if ((isObjectType(defined) || isInterfaceType(defined)) && !isIntrospectionType(defined)) {
          for (const name of Object.keys(defined.getFields())) {
            if (!shown.isFieldVisible(defined.name, name)) {
              problems.push(`shows ${defined.name}.${name}, which is hidden`);
            }
          }
        }
      }
      if (!sliceSchema.getQueryType() && !sliceSchema.getMutationType()) {
        problems.push('no root type: nothing says how to reach what the slice shows');
      }
      if (sliceProblems(result.sdl).includes(MISSING_QUERY_ROOT) && sliceSchema.getQueryType()) {
        problems.push('has a Query type and still reports a missing query root');
      }
      // With a field cap under the default, the field that links two input types can be cut.
      if ((options.maxFields ?? 60) >= 60) {
        const reachable = buildSchemaGraph(sliceSchema).visibleTypes;
        for (const name of definedTypeNames(sliceSchema)) {
          if (!reachable.has(name)) {
            problems.push(`${name} is defined but no root field of the slice leads to it`);
          }
        }
      }
    }
    if (result.sdl.length > options.budget && result.included.length > 1) {
      problems.push(
        `${result.sdl.length} characters for a budget of ${options.budget}, with ${result.included.length} hits`,
      );
    }
    for (const name of HIDDEN_NAMES) {
      if (mentions(result.sdl, name)) {
        problems.push(`mentions ${name}, which is hidden`);
      }
    }
  }
  const label = `[${hits.map(coordinateOf).join(' + ')}] budget ${options.budget}${
    options.maxFields ? ` maxFields ${options.maxFields}` : ''
  }${options.deepen === false ? ' no deepening' : ''}${
    options.printedDirectives ? ` printing @${[...options.printedDirectives].join(' @')}` : ''
  }`;
  return problems.map(problem => `${label}: ${problem}`);
}

/** The first few distinct problems: a broken rule fails thousands of slices the same way. */
function distinct(problems: string[], limit = 12): string[] {
  const seen = new Set<string>();
  const kept: string[] = [];
  for (const problem of problems) {
    const key = problem.slice(problem.indexOf(': ') + 2).replace(/"[^"]*"|\d+/g, '…');
    if (!seen.has(key)) {
      seen.add(key);
      kept.push(problem);
    }
  }
  return kept.slice(0, limit);
}

const BUDGETS = [500, 1000, 2000, 4000, 8000, 20_000, 60_000];
const ALL_HITS = allHitsOf(schema);

describe('buildSlice', () => {
  describe('properties of every slice', () => {
    it('holds for each thing the schema has, alone, at every budget', () => {
      const problems: string[] = [];
      for (const hit of ALL_HITS) {
        for (const budget of BUDGETS) {
          problems.push(...problemsOf([hit], { budget }));
        }
      }
      expect(distinct(problems)).toEqual([]);
    }, 60_000);

    it('holds for each thing alone when @agent is printed and the field cap is lifted', () => {
      const problems: string[] = [];
      const printedDirectives = new Set(['agent']);
      for (const hit of ALL_HITS) {
        for (const budget of [500, 3000, 60_000]) {
          problems.push(...problemsOf([hit], { budget, printedDirectives, maxFields: 250 }));
        }
      }
      expect(distinct(problems)).toEqual([]);
    }, 60_000);

    it('holds for random combinations of hits, budgets and options', () => {
      const random = seededRandom(20_261_207);
      const problems: string[] = [];
      for (let round = 0; round < 2500; round += 1) {
        const hits = Array.from({ length: 1 + Math.floor(random() * 6) }, () =>
          pick(random, ALL_HITS),
        );
        problems.push(
          ...problemsOf(hits, {
            budget: pick(random, [500, 700, 1000, 1500, 2500, 4000, 8000, 20_000, 60_000]),
            deepen: random() < 0.75,
            maxFields: pick(random, [undefined, undefined, 250, 60, 5, 1]),
            printedDirectives: pick(random, [
              undefined,
              new Set(['agent']),
              new Set(['agent', 'requiresAuth', 'label']),
            ]),
          }),
        );
      }
      expect(distinct(problems)).toEqual([]);
    }, 60_000);

    it('holds when fields below the roots are hidden as well', () => {
      const random = seededRandom(20_261_231);
      const problems: string[] = [];
      for (const hit of ALL_HITS) {
        for (const budget of [500, 3000, 60_000]) {
          problems.push(...problemsOf([hit], { budget }, withClosedFields));
        }
      }
      for (let round = 0; round < 1000; round += 1) {
        const hits = Array.from({ length: 2 + Math.floor(random() * 4) }, () =>
          pick(random, ALL_HITS),
        );
        const options = {
          budget: pick(random, [700, 1500, 4000, 20_000, 60_000]),
          deepen: random() < 0.75,
          maxFields: pick(random, [undefined, 250, 60]),
        };
        problems.push(...problemsOf(hits, options, withClosedFields));
      }
      expect(distinct(problems)).toEqual([]);
    }, 60_000);

    it('holds for pairs of an interface or union and the types that belong to it', () => {
      // The combinations where one definition constrains another: an implementer has to carry
      // what its interface shows.
      const related = ALL_HITS.filter(hit =>
        [
          'Node',
          'FinancialEntity',
          'Business',
          'TaxCategory',
          'Document',
          'Invoice',
          'Receipt',
          'BusinessTripExpense',
          'BusinessTripFlightExpense',
          'BusinessTripAccommodationExpense',
          'Error',
          'CommonError',
          'SearchResult',
          'UploadDocumentResult',
        ].includes(hit.typeName),
      );
      const problems: string[] = [];
      for (const [i, first] of related.entries()) {
        for (const [j, second] of related.entries()) {
          if (i !== j) {
            // Bare definitions for half of the pairs, a tight budget with deepening for the rest.
            const options = (i + j) % 2 ? { budget: 60_000, deepen: false } : { budget: 1500 };
            problems.push(...problemsOf([first, second], options));
          }
        }
      }
      expect(distinct(problems)).toEqual([]);
    }, 60_000);

    it('is the same slice every time, and leaves the hits it was given alone', () => {
      const hits = Object.freeze(
        [field('Query', 'allCharges'), type('Invoice'), enumValue('Currency', 'USD')].map(hit =>
          Object.freeze(hit),
        ),
      );

      const first = slice(hits);
      expect(slice(hits)).toEqual(first);
      expect(first.included).toEqual(hits);
    });
  });

  describe('a field that is hidden below the roots', () => {
    const closedSlice = (hits: readonly SliceHit[], options: Partial<SliceOptions> = {}) =>
      buildSlice(schema, withClosedFields, hits, { budget: 60_000, ...options });

    it('is not among the fields of its type, nor named with those left out', () => {
      const whole = closedSlice([type('Transaction')]);
      const capped = closedSlice([type('Transaction')], { maxFields: 2 });

      expect(fieldNames(built(whole), 'Transaction')).toEqual(
        fieldNames(schema, 'Transaction').filter(name => name !== 'sourceDescription'),
      );
      expect(capped.sdl).toContain('# 4 more fields (');
      expect(mentions(whole.sdl + capped.sdl, 'sourceDescription')).toBe(false);
    });

    it('cannot be asked for', () => {
      expect(closedSlice([field('Transaction', 'sourceDescription')])).toMatchObject({
        sdl: '',
        omitted: [field('Transaction', 'sourceDescription')],
      });
    });

    it('does not stand for its type where the type is only mentioned', () => {
      const mentioned = [field('Charge', 'owner')];

      // A type that is only mentioned is shown by its id and its name.
      expect(fieldNames(built(slice(mentioned, { deepen: false })), 'Business')).toEqual([
        'id',
        'name',
      ]);
      expect(fieldNames(built(closedSlice(mentioned, { deepen: false })), 'Business')).toEqual([
        'id',
      ]);
    });

    it('stays when its type has no other: a type without fields is not valid SDL', () => {
      const noCountry = buildSchemaGraph(
        schema,
        agentAccess(schema, { closedFields: new Set(['Country.code', 'Country.name']) }),
      );

      for (const hit of [type('Country'), field('Business', 'country')]) {
        const { sdl } = buildSlice(schema, noCountry, [hit], { budget: 8000 });
        expect(sliceProblemsBesidesMissingQuery(sdl)).toEqual([]);
        expect(fieldNames(buildSchema(sdl), 'Country')).toEqual(['code']);
      }
    });
  });

  describe('what a hit brings with it', () => {
    it('shows a root field with every argument, their input types, and the type it returns', () => {
      const result = slice([field('Query', 'allCharges')], { deepen: false });
      const sliced = built(result);

      expect(result.included).toEqual([field('Query', 'allCharges')]);
      expect(result.omitted).toEqual([]);
      expect(fieldNames(sliced, 'Query')).toEqual(['allCharges']);
      expect(argNames(sliced, 'Query', 'allCharges')).toEqual(['filters', 'page', 'limit']);
      expect(fieldNames(sliced, 'ChargeFilter')).toEqual(fieldNames(schema, 'ChargeFilter'));
      // PaginatedCharges is a wrapper: the slice looks through it and shows Charge as well.
      expect(fieldNames(sliced, 'PaginatedCharges')).toEqual(['nodes', 'pageInfo']);
      expect(fieldNames(sliced, 'PageInfo')).toEqual(['totalPages', 'currentPage']);
      expect(fieldNames(sliced, 'Charge')).toEqual(
        fieldNames(schema, 'Charge').filter(name => name !== 'oldTags'),
      );
    });

    it('keeps the description of the hit whole, and the first sentence of what surrounds it', () => {
      const { sdl } = slice([field('Charge', 'ledger')], { deepen: false });

      expect(sdl).toContain('"Double-entry bookkeeping records generated for the charge."');
      // Charge's own description has three sentences; as context it gets the first.
      expect(sdl).toContain('"A charge: one economic event (a purchase, a salary, a transfer)."');
      expect(sdl).not.toContain('It groups the bank');
    });

    it('shows a type that was asked for with its whole description', () => {
      const sliced = built(slice([type('Charge')]));

      expect(sliced.getType('Charge')!.description!.trim()).toBe(
        schema.getType('Charge')!.description!.replace(/\s+/g, ' ').trim(),
      );
    });

    it('leads to a nested type through the fields that reach it', () => {
      const sliced = built(slice([type('FinancialAccount')], { deepen: false }));

      // Query.transactionsByDate → Transaction.account → FinancialAccount
      expect(fieldNames(sliced, 'Query')).toEqual(['transactionsByDate']);
      expect(fieldNames(sliced, 'Transaction')).toEqual(['id', 'account']);
      expect(fieldNames(sliced, 'FinancialAccount')).toEqual(
        fieldNames(schema, 'FinancialAccount'),
      );
      expect(fieldNames(sliced, 'FinancialAccountType')).toEqual(
        fieldNames(schema, 'FinancialAccountType'),
      );
      // Nothing else: the types on the way are stubs, and the hit returns no other type.
      expect(definedTypeNames(sliced).sort()).toEqual([
        'Currency',
        'FinancialAccount',
        'FinancialAccountType',
        'Query',
        'TimelessDate',
        'Transaction',
        'UUID',
      ]);
    });

    it('looks through a small type to what it returns', () => {
      // LedgerBalance has two fields, so it counts as a wrapper: the slice goes on to
      // FinancialEntity, which has three, and on to Charge.
      const sliced = built(slice([type('LedgerBalance')], { deepen: false }));

      expect(fieldNames(sliced, 'LedgerBalance')).toEqual(['isBalanced', 'unbalancedEntities']);
      expect(fieldNames(sliced, 'FinancialEntity')).toEqual(['id', 'name', 'charges']);
      expect(fieldNames(sliced, 'Charge')).toEqual(
        fieldNames(schema, 'Charge').filter(name => name !== 'oldTags'),
      );
      // And stops there: what Charge returns is left as stubs.
      expect(fieldNames(sliced, 'Transaction')).toEqual(['id']);
    });

    it('marks a type as cut short, with the coordinate that shows the rest', () => {
      const { sdl } = slice([type('FinancialAccount')], { deepen: false });

      // Transaction has seven fields; two are shown, and the rest are named.
      expect(sdl).toMatch(
        /# 5 more fields \((\w+, ){4}\w+\): ask for the coordinate "Transaction" to see all/,
      );
      // FinancialAccount was asked for: it is whole, so nothing says otherwise.
      expect(sdl).not.toContain('"FinancialAccount" to see all');
    });

    it('says "field" for one field left out', () => {
      const { sdl } = slice([field('Tag', 'name')], { deepen: false });

      expect(sdl).toMatch(/# 1 more field \(\w+\): ask for the coordinate "Tag" to see all/);
    });

    it('never says a root type is cut short', () => {
      const { sdl } = slice([field('Query', 'charge')]);

      expect(sdl).not.toContain('"Query" to see all');
    });

    it('reaches a concrete type through the field that returns its interface', () => {
      const result = slice([type('Invoice')]);
      const sliced = built(result);

      expect(fieldNames(sliced, 'Query')).toEqual(['document']);
      expect(fieldNames(sliced, 'Invoice')).toEqual(fieldNames(schema, 'Invoice'));
      const invoice = sliced.getType('Invoice');
      expect(isObjectType(invoice) && invoice.getInterfaces().map(i => i.name)).toEqual([
        'Document',
      ]);
      expect(result.sdl).toContain('# implemented by Invoice, Receipt\ninterface Document');
    });

    it('shows a union with all its members', () => {
      const sliced = built(slice([type('SearchResult')]));

      expect(fieldNames(sliced, 'Query')).toEqual(['search']);
      expect(fieldNames(sliced, 'SearchResult')).toEqual(['Charge', 'Business', 'Invoice']);
      expect(fieldNames(sliced, 'Business')).toEqual(fieldNames(schema, 'Business'));
    });

    it('shows an enum value with its whole enum and a field that uses it', () => {
      const sliced = built(slice([enumValue('MissingChargeInfo', 'TAGS')], { deepen: false }));

      expect(fieldNames(sliced, 'MissingChargeInfo')).toEqual(
        fieldNames(schema, 'MissingChargeInfo'),
      );
      expect(fieldNames(sliced, 'Query')).toEqual(['charge']);
      expect(fieldNames(sliced, 'Charge')).toEqual(['id', 'missingInfo']);
    });

    it('shows an input field with its input type and the way up to the argument taking it', () => {
      const sliced = built(slice([inputField('PrecisionInput', 'unit')], { deepen: false }));

      expect(fieldNames(sliced, 'PrecisionInput')).toEqual(['digits', 'unit']);
      expect(fieldNames(sliced, 'PrecisionUnit')).toEqual(['UNIT', 'CENT']);
      // PrecisionInput ← RoundingInput ← MoneyInput ← AmountRangeInput ← ChargeFilter ← allCharges
      for (const name of ['RoundingInput', 'MoneyInput', 'AmountRangeInput', 'ChargeFilter']) {
        expect(fieldNames(sliced, name)).toEqual(fieldNames(schema, name));
      }
      expect(argNames(sliced, 'Query', 'allCharges')).toContain('filters');
    });

    it('shows a scalar with its description and a field that uses it', () => {
      const result = slice([type('TimelessDate')], { budget: 500 });

      expect(result.sdl).toContain('"A calendar date, formatted YYYY-MM-DD."\nscalar TimelessDate');
      expect(fieldNames(built(result), 'Query')).toEqual(['allCharges']);
    });

    it('shows an argument of a field below the roots through that field', () => {
      const sliced = built(slice([enumValue('ValidationRule', 'BALANCE')], { deepen: false }));

      expect(argNames(sliced, 'Charge', 'validation')).toEqual(['strict', 'rules']);
      expect(fieldNames(sliced, 'Query')).toEqual(['charge']);
    });

    it('prints default values as the schema has them', () => {
      const { sdl } = slice([field('Query', 'allCharges'), field('Query', 'exchangeRate')]);

      expect(sdl).toContain('page: Int = 1');
      expect(sdl).toContain('limit: Int = 50');
      expect(sdl).toContain('to: Currency = ILS');
      expect(sdl).toContain('withMissingInfo: Boolean = false');
      // As written in graphql 17; graphql 16 prints it without the inner spaces, and with the
      // default of `ChargeSortInput.descending` filled in.
      expect(sdl).toMatch(
        /sortBy: ChargeSortInput = (\{ field: DATE \}|\{field: DATE, descending: true\})/,
      );
      expect(sdl).toContain('currency: Currency! = ILS');
    });

    it('keeps @oneOf on an input type', () => {
      const result = slice([field('Query', 'chargeByRef')]);
      const ref = built(result).getType('ChargeRef');

      expect(result.sdl).toContain('input ChargeRef @oneOf {');
      expect(isInputObjectType(ref) && ref.isOneOf).toBe(true);
    });

    it('puts the query type before the mutation type, whatever the order of the hits', () => {
      const { sdl } = slice([field('Mutation', 'updateChargeTags'), field('Query', 'charge')]);

      expect(sdl.startsWith('type Query {')).toBe(true);
      expect(sdl.indexOf('type Query {')).toBeLessThan(sdl.indexOf('type Mutation {'));
    });

    it('returns no slice for no hits', () => {
      expect(slice([])).toEqual({ sdl: '', included: [], omitted: [], form: 'normal' });
    });
  });

  describe('interfaces', () => {
    it('gives an implementer every argument its interface shows for a field', () => {
      // FinancialEntity.charges is shown with its arguments; Business takes them too, plus one.
      const result = slice([field('FinancialEntity', 'charges'), field('Business', 'taxId')], {
        deepen: false,
      });

      expect(sliceProblems(result.sdl)).toEqual([]);
      const sliced = buildSchema(result.sdl);
      expect(argNames(sliced, 'FinancialEntity', 'charges')).toEqual(['filters', 'limit']);
      expect(argNames(sliced, 'Business', 'charges')).toEqual(
        expect.arrayContaining(['filters', 'limit']),
      );
    });

    it('does so for an interface asked for by name at any budget', () => {
      for (const budget of BUDGETS) {
        expect(sliceProblems(slice([type('FinancialEntity')], { budget }).sdl)).toEqual([]);
        expect(sliceProblems(slice([type('Document')], { budget }).sdl)).toEqual([]);
      }
    });

    it('defines the narrower type an implementer returns for an interface field', () => {
      // BusinessTripExpense.receipt is a Document; the flight expense narrows it to Invoice.
      const result = slice(
        [field('BusinessTripFlightExpense', 'path'), field('BusinessTripExpense', 'receipt')],
        { deepen: false },
      );

      expect(sliceProblems(result.sdl)).toEqual([]);
      const sliced = buildSchema(result.sdl);
      expect(fieldNames(sliced, 'BusinessTripFlightExpense')).toEqual(
        expect.arrayContaining(['receipt', 'path']),
      );
      expect(sliced.getType('Invoice')).toBeDefined();
      expect(subsetProblems(sliced, schema)).toEqual([]);
    });

    it('lists only the interfaces the slice contains, and carries their fields', () => {
      const sliced = built(slice([field('Invoice', 'serialNumber')], { deepen: false }));
      const invoice = sliced.getType('Invoice');

      // Invoice implements Document & Node; only Document is on the way to it.
      expect(isObjectType(invoice) && invoice.getInterfaces().map(i => i.name)).toEqual([
        'Document',
      ]);
      expect(sliced.getType('Node')).toBeUndefined();
      expect(fieldNames(sliced, 'Invoice')).toEqual(['id', 'serialNumber']);
    });

    it('says which types implement an interface', () => {
      const { sdl } = slice([type('BusinessTripExpense')]);

      expect(sdl).toContain(
        '# implemented by BusinessTripFlightExpense, BusinessTripAccommodationExpense\n' +
          'interface BusinessTripExpense {',
      );
    });
  });

  describe('descriptions', () => {
    /** A one-type schema whose descriptions are all `text`. */
    function described(text: string) {
      const tiny = buildSchema(`
        type Query { thing(arg: Int): Thing }
        type Thing { id: ID! value(arg: Int): String other: Other }
        type Other { id: ID! flag: Flag }
        enum Flag { ON OFF }
      `);
      const thing = tiny.getType('Thing');
      const flag = tiny.getType('Flag');
      if (!isObjectType(thing) || !isEnumType(flag)) {
        throw new Error('unexpected fixture');
      }
      thing.description = text;
      thing.getFields()['value']!.description = text;
      thing.getFields()['value']!.args[0]!.description = text;
      thing.getFields()['other']!.description = text;
      tiny.getQueryType()!.getFields()['thing']!.description = text;
      flag.description = text;
      flag.getValues()[0]!.description = text;
      return { tiny, tinyGraph: buildSchemaGraph(tiny) };
    }

    it.each([
      ['ends with a quote', 'Use "this"'],
      ['ends with two quotes', 'An empty string is ""'],
      ['is nothing but a quoted word', '"quoted"'],
      ['starts with a quote', '"Charge" is the word for it'],
      ['ends with a backslash', 'A Windows path such as C:\\'],
      ['has a backslash inside', 'Escape n with \\ before it'],
      ['has a triple quote inside', 'Written as """text""" in SDL'],
      ['ends with a triple quote', 'Close it with """'],
      ['has a quote and then a sentence', 'Say "no". Then stop.'],
      ['is a single quote character', '"'],
    ])('prints a description that %s', (_label, text) => {
      const { tiny, tinyGraph } = described(text);

      for (const hits of [
        [type('Thing')],
        [field('Thing', 'value')],
        [field('Query', 'thing')],
        [type('Other')],
        [enumValue('Flag', 'ON')],
      ]) {
        for (const budget of [150, 8000]) {
          const result = buildSlice(tiny, tinyGraph, hits, { budget });
          expect(sliceProblems(result.sdl), `${coordinateOf(hits[0]!)} at ${budget}`).toEqual([]);
        }
      }

      // What was asked for keeps its text, apart from white space at the ends.
      const whole = buildSchema(buildSlice(tiny, tinyGraph, [type('Thing')], { budget: 8000 }).sdl);
      expect(whole.getType('Thing')!.description!.trim()).toBe(text);
    });

    it('prints the descriptions of the fixture that end in a quote', () => {
      // Charge (whole description), Charge.status (as a hit) and Charge.tags (as context).
      for (const hits of [
        [type('Charge')],
        [field('Charge', 'status')],
        [field('Query', 'charge')],
      ]) {
        expect(sliceProblems(slice(hits).sdl)).toEqual([]);
      }
      const charge = built(slice([type('Charge')])).getType('Charge');
      expect(isObjectType(charge) && charge.getFields()['tags']!.description!.trim()).toBe(
        'Labels the user attached, such as "food" or "travel"',
      );
    });

    it('collapses white space, so a description is one line', () => {
      const { tiny, tinyGraph } = described('First line.\n\n   Second   line,\tafter a tab.');
      const { sdl } = buildSlice(tiny, tinyGraph, [type('Thing')], { budget: 8000 });

      expect(sdl).toContain('"First line. Second line, after a tab."\ntype Thing');
    });

    it('cuts a long description of a hit at 700 characters, and of context at 160', () => {
      const long = `${'word '.repeat(300).trim()}.`;
      const { tiny, tinyGraph } = described(long);
      const sliced = buildSchema(
        buildSlice(tiny, tinyGraph, [type('Thing')], { budget: 60_000 }).sdl,
      );
      const thing = sliced.getType('Thing');
      const flag = sliced.getType('Flag');

      expect(thing!.description).toHaveLength(700);
      expect(thing!.description!.endsWith('…')).toBe(true);
      // `Flag` was not asked for: it is there because `Thing` leads to it.
      expect(flag!.description!.length).toBeLessThanOrEqual(160);
      expect(flag!.description!.endsWith('…')).toBe(true);
    });

    it('describes the members of a type that was asked for as fully as the type', () => {
      const long = `${'word '.repeat(300).trim()}.`;
      const { tiny, tinyGraph } = described(long);
      const thing = buildSchema(
        buildSlice(tiny, tinyGraph, [type('Thing')], { budget: 60_000 }).sdl,
      ).getType('Thing');

      const member = isObjectType(thing) ? thing.getFields()['value']!.description! : '';
      expect(member).toHaveLength(700);
    });

    it('gives up what it says about returned types before what it says about arguments', () => {
      const roomy = slice([field('Query', 'allCharges')], { budget: 60_000, deepen: false });
      // Enough for what a call needs, not for every description.
      const tight = slice([field('Query', 'allCharges')], {
        budget: roomy.sdl.length - 200,
        deepen: false,
      });

      expect(roomy.form).toBe('normal');
      expect(tight.form).toBe('call');
      expect(tight.sdl.length).toBeLessThanOrEqual(roomy.sdl.length - 200);
      // What is sent keeps a sentence each: the argument, and the fields of its input type.
      expect(tight.sdl).toContain('"Narrows the list down."');
      expect(tight.sdl).toContain('"Only charges carrying one of these tag names."');
      // What comes back is named, not described.
      expect(roomy.sdl).toContain('"Free-text note the user wrote about the charge."');
      expect(tight.sdl).not.toContain('"Free-text note the user wrote about the charge."');
      expect(roomy.sdl).toContain('"What allCharges can be narrowed down by."');
      expect(tight.sdl).not.toContain('"What allCharges can be narrowed down by."');
      // The hit keeps its own, and a scalar keeps its format.
      expect(tight.sdl).toContain('All charges of the business, newest first.');
      expect(tight.sdl).toContain('"A UUID string."\nscalar UUID');
      expect(sliceProblems(tight.sdl)).toEqual([]);
    });

    it('leaves out, and names, the fields that lead only to a stub when it has to say less', () => {
      const roomy = slice([field('Query', 'allCharges')], { budget: 60_000, deepen: false });
      const tight = slice([field('Query', 'allCharges')], {
        budget: roomy.sdl.length - 200,
        deepen: false,
      });

      // Transaction and Document are shown by their id alone: the fields that lead to them go,
      // and so do the two types.
      expect(fieldNames(built(roomy), 'Charge')).toContain('transactions');
      expect(fieldNames(built(tight), 'Charge')).not.toContain('transactions');
      expect(built(tight).getType('Transaction')).toBeUndefined();
      expect(tight.sdl).toMatch(
        /# \d+ more fields \([\w, ]*\btransactions\b[\w, ]*\): ask for the coordinate "Charge" to see all/,
      );
      // A small type is shown whole, so the field that leads to it stays.
      expect(fieldNames(built(tight), 'Charge')).toContain('totalAmount');
      expect(fieldNames(built(tight), 'Money')).toEqual(['raw', 'formatted', 'currency']);
    });

    it('goes down to names and types when even that is far over the budget', () => {
      const tiny = slice([field('Query', 'allCharges')], { budget: 500, deepen: false });

      expect(tiny.form).toBe('terse');
      expect(tiny.sdl).not.toContain('"Narrows the list down."');
      expect(tiny.sdl).not.toContain('"Only charges carrying one of these tag names."');
      // The hit keeps its own description, and a scalar its format.
      expect(tiny.sdl).toContain('All charges of the business, newest first.');
      expect(tiny.sdl).toContain('"A UUID string."\nscalar UUID');
      expect(sliceProblems(tiny.sdl)).toEqual([]);
    });

    it('keeps the description of an input field that was asked for, when the rest are dropped', () => {
      const hit = [inputField('ChargeFilter', 'withMissingInfo')];
      const roomy = slice(hit, { deepen: false });
      const tiny = slice(hit, { budget: 300, deepen: false });

      expect(tiny.form).toBe('terse');
      expect(tiny.sdl).toContain(
        '"Only charges with missing documents, transactions or other information."',
      );
      expect(tiny.sdl).not.toContain('"Only charges carrying one of these tag names."');
      expect(roomy.sdl).toContain('"Only charges carrying one of these tag names."');
    });

    it('never prints a type with no fields', () => {
      // Every field of a type can lead to a stub. One of them stays, or the SDL would not parse.
      for (const budget of [300, 800, 1500, 3000]) {
        for (const hit of ALL_HITS) {
          const result = slice([hit], { budget, deepen: false });
          if (result.sdl) {
            expect(
              sliceProblemsBesidesMissingQuery(result.sdl),
              `${coordinateOf(hit)} at ${budget}`,
            ).toEqual([]);
          }
        }
      }
    });
  });

  describe('deprecation', () => {
    it('leaves a deprecated field out of a type shown in full, and out of the count of the rest', () => {
      const result = slice([type('Charge')]);

      expect(fieldNames(built(result), 'Charge')).not.toContain('oldTags');
      expect(result.sdl).not.toContain('"Charge" to see all');
    });

    it('shows a deprecated field that was asked for, marked with its reason', () => {
      const result = slice([field('Charge', 'oldTags')], { deepen: false });
      const charge = built(result).getType('Charge');

      expect(result.sdl).toContain('oldTags: [String!] @deprecated(reason: "Use tags.")');
      expect(isObjectType(charge) && charge.getFields()['oldTags']!.deprecationReason).toBe(
        'Use tags.',
      );
    });

    it('shows a deprecated root field that was asked for', () => {
      const result = slice([field('Query', 'oldCharges')]);

      expect(result.sdl).toContain('oldCharges: [Charge!]! @deprecated(reason: "Use allCharges.")');
      expect(sliceProblems(result.sdl)).toEqual([]);
    });

    it('marks a deprecated enum value', () => {
      const currency = built(slice([type('Currency')])).getType('Currency');

      expect(isEnumType(currency) && currency.getValue('GBP')!.deprecationReason).toBeTruthy();
      expect(isEnumType(currency) && currency.getValue('USD')!.deprecationReason).toBeFalsy();
    });

    it('leaves a deprecated input field out of its input type, and out of the count of the rest', () => {
      const result = slice([field('Mutation', 'updateCharge')]);

      expect(fieldNames(built(result), 'UpdateChargeInput')).toEqual([
        'userDescription',
        'tags',
        'counterpartyId',
        'ref',
      ]);
      expect(result.sdl).not.toContain('"UpdateChargeInput" to see all');
    });

    it('shows a deprecated input field that was asked for, marked with its reason', () => {
      const result = slice([inputField('UpdateChargeInput', 'legacyNote')]);

      expect(result.sdl).toContain(
        'legacyNote: String @deprecated(reason: "Ignored. Use userDescription.")',
      );
      expect(sliceProblemsBesidesMissingQuery(result.sdl)).toEqual([]);
    });

    it('leaves a deprecated argument out', () => {
      const result = slice([field('Query', 'allBusinesses')]);

      expect(argNames(built(result), 'Query', 'allBusinesses')).toEqual(['name']);
    });

    it('still prints a field for a type whose fields are all deprecated', () => {
      for (const hits of [[type('LegacySummary')], [field('Query', 'legacySummary')]]) {
        const result = slice(hits);

        expect(sliceProblems(result.sdl)).toEqual([]);
        expect(fieldNames(buildSchema(result.sdl), 'LegacySummary').length).toBeGreaterThan(0);
      }
    });
  });

  describe('field caps', () => {
    const wideFields = fieldNames(schema, 'WideReport');
    const wideOptions = fieldNames(schema, 'WideReportOptions');

    it('shows the first 60 fields of a wide type and says how many are left', () => {
      const result = slice([type('WideReport')], { budget: 60_000 });

      expect(wideFields).toHaveLength(74);
      expect(fieldNames(built(result), 'WideReport')).toEqual(wideFields.slice(0, 60));
      // The first dozen of the fields left out are named.
      expect(result.sdl).toContain(
        `# 14 more fields (${wideFields.slice(60, 72).join(', ')}, …): ask for the coordinate "WideReport" to see all`,
      );
    });

    it('shows them all when the cap allows', () => {
      const result = slice([type('WideReport')], { budget: 60_000, maxFields: 250 });

      expect(fieldNames(built(result), 'WideReport')).toEqual(wideFields);
      expect(result.sdl).not.toContain('"WideReport" to see all');
    });

    it('goes by the cap it is given', () => {
      const result = slice([type('WideReport')], { maxFields: 5, deepen: false });

      expect(fieldNames(built(result), 'WideReport')).toEqual(wideFields.slice(0, 5));
      expect(result.sdl).toContain(
        `# 69 more fields (${wideFields.slice(5, 17).join(', ')}, …): ask for the coordinate "WideReport" to see all`,
      );
    });

    it('caps a wide input type the same way', () => {
      const result = slice([field('Query', 'wideReport')], { budget: 60_000, deepen: false });
      const shown = fieldNames(built(result), 'WideReportOptions');

      expect(wideOptions).toHaveLength(66);
      expect(shown.slice(0, 60)).toEqual(wideOptions.slice(0, 60));
      expect(result.sdl).toMatch(
        /# \d+ more fields? \([\w, ]+\): ask for the coordinate "WideReportOptions" to see all/,
      );
    });

    it('keeps a required field of an input type that lies past the cap', () => {
      // Without `currency` nobody can write a valid WideReportOptions.
      const result = slice([field('Query', 'wideReport')], { budget: 60_000, deepen: false });
      const shown = fieldNames(built(result), 'WideReportOptions');

      expect(shown).toContain('currency');
      expect(shown).toHaveLength(61);
      expect(result.sdl).toMatch(
        /# 5 more fields \((\w+, ){4}\w+\): ask for the coordinate "WideReportOptions" to see all/,
      );
    });
  });

  describe('nested input types', () => {
    it('shows input types in full down to the third level, then only what must be sent', () => {
      const sliced = built(slice([field('Query', 'allCharges')], { deepen: false }));

      // ChargeFilter → AmountRangeInput → MoneyInput: whole.
      expect(fieldNames(sliced, 'ChargeFilter')).toEqual(fieldNames(schema, 'ChargeFilter'));
      expect(fieldNames(sliced, 'ChargeSortInput')).toEqual(['field', 'descending']);
      expect(fieldNames(sliced, 'AmountRangeInput')).toEqual(['min', 'max']);
      expect(fieldNames(sliced, 'MoneyInput')).toEqual(['raw', 'currency', 'rounding']);
      // One deeper: the required field only.
      expect(fieldNames(sliced, 'RoundingInput')).toEqual(['precision']);
      // And deeper still, with nothing required: the first field.
      expect(fieldNames(sliced, 'PrecisionInput')).toEqual(['digits']);
      expect(sliced.getType('RoundingMode')).toBeUndefined();
      expect(sliced.getType('PrecisionUnit')).toBeUndefined();
    });

    it('says what it left out of them', () => {
      const { sdl } = slice([field('Query', 'allCharges')], { deepen: false });

      expect(sdl).toMatch(
        /# 2 more fields \(\w+, \w+\): ask for the coordinate "RoundingInput" to see all/,
      );
      expect(sdl).toMatch(
        /# 1 more field \(\w+\): ask for the coordinate "PrecisionInput" to see all/,
      );
    });

    it('shows a deep input type whole when it is asked for by name', () => {
      const sliced = built(
        slice([field('Query', 'allCharges'), type('RoundingInput')], { deepen: false }),
      );

      expect(fieldNames(sliced, 'RoundingInput')).toEqual(['mode', 'precision', 'note']);
      expect(fieldNames(sliced, 'RoundingMode')).toEqual(['UP', 'DOWN']);
      expect(fieldNames(sliced, 'PrecisionInput')).toEqual(['digits', 'unit']);
    });

    it('survives an input type that refers to itself', () => {
      const sliced = built(slice([inputField('ChargeFilter', 'and')]));

      expect(fieldNames(sliced, 'ChargeFilter')).toEqual(fieldNames(schema, 'ChargeFilter'));
    });
  });

  describe('applied directives', () => {
    it('prints none but @deprecated unless told to', () => {
      const { sdl } = slice([
        field('Mutation', 'deleteCharge'),
        field('Mutation', 'updateChargeTags'),
      ]);

      expect(sdl).not.toContain('@agent');
      expect(sdl).not.toContain('@requiresAuth');
      expect(sdl).not.toContain('directive @');
    });

    it('prints the ones it is told to, as applied, and defines each once', () => {
      const result = slice(
        [
          field('Mutation', 'deleteCharge'),
          field('Mutation', 'updateChargeTags'),
          field('Mutation', 'uploadDocument'),
        ],
        { printedDirectives: new Set(['agent']) },
      );

      expect(result.sdl).toContain(
        'deleteCharge(chargeId: UUID!): Boolean! @agent(destructive: true)',
      );
      expect(result.sdl).toContain(
        'updateChargeTags(chargeId: UUID!, tags: [String!]!): Charge! @agent\n',
      );
      expect(result.sdl).toContain('@agent(external: true)');
      expect(result.sdl).not.toContain('@requiresAuth');
      expect(result.sdl.match(/^directive @/gm)).toHaveLength(1);
      expect(result.sdl).toContain(
        'directive @agent(destructive: Boolean! = false, external: Boolean! = false) on FIELD_DEFINITION',
      );

      // A reader of the slice gets the same answer as a reader of the schema.
      const mutation = buildSchema(result.sdl).getMutationType()!;
      expect(agentDirectiveOf(mutation.getFields()['deleteCharge']!)).toEqual({
        destructive: true,
        external: false,
      });
      expect(agentDirectiveOf(mutation.getFields()['uploadDocument']!)).toEqual({
        destructive: false,
        external: true,
      });
      expect(agentDirectiveOf(mutation.getFields()['updateChargeTags']!)).toEqual({
        destructive: false,
        external: false,
      });
    });

    it('does not define @deprecated, which every schema has', () => {
      const { sdl } = slice([field('Charge', 'oldTags')], {
        printedDirectives: new Set(['agent', 'deprecated']),
      });

      expect(sdl).toContain('@deprecated(reason: "Use tags.")');
      expect(sdl).not.toContain('directive @deprecated');
      expect(sdl.match(/@deprecated/g)).toHaveLength(1);
    });

    it('defines a repeatable directive as repeatable', () => {
      const result = slice([field('Query', 'labelled')], {
        printedDirectives: new Set(['label']),
      });

      expect(result.sdl).toContain('labelled: String @label(name: "a") @label(name: "b")');
      expect(sliceProblems(result.sdl)).toEqual([]);
      expect(buildSchema(result.sdl).getDirective('label')!.isRepeatable).toBe(true);
    });

    it('defines the type of a directive argument', () => {
      const result = slice([field('Query', 'guarded')], {
        printedDirectives: new Set(['access']),
      });

      expect(result.sdl).toContain('guarded: String @access(level: ADMIN)');
      expect(sliceProblems(result.sdl)).toEqual([]);
      expect(fieldNames(buildSchema(result.sdl), 'AccessLevel')).toEqual(['MEMBER', 'ADMIN']);
    });
  });

  describe('what is hidden or does not exist', () => {
    it.each([
      ['a hidden mutation', field('Mutation', 'mergeBusinesses')],
      ['a type only a hidden mutation returns', type('ApiKey')],
      ['a field of such a type', field('ApiKey', 'secret')],
      ['an input type only a hidden mutation takes', type('RotateApiKeyInput')],
      ['a field of such an input type', inputField('RotateApiKeyInput', 'name')],
      ['an enum only a hidden mutation takes', type('FeatureFlag')],
      ['a value of such an enum', enumValue('FeatureFlag', 'NEW_LEDGER')],
      ['a type no field uses', type('AccessLevel')],
      ['a type that does not exist', type('Nope')],
      ['a field that does not exist', field('Charge', 'nope')],
      ['a field of a type that does not exist', field('Nope', 'id')],
      ['an input field that does not exist', inputField('ChargeFilter', 'nope')],
      ['an enum value that does not exist', enumValue('Currency', 'NOPE')],
      ['a field of an enum', field('Currency', 'ILS')],
      ['an input field of an object type', inputField('Charge', 'id')],
      ['an enum value of an object type', enumValue('Charge', 'id')],
      ['an introspection field', field('Query', '__typename')],
      ['an introspection type', type('__Schema')],
    ])('omits %s', (_label, hit) => {
      expect(slice([hit])).toEqual({ sdl: '', included: [], omitted: [hit], form: 'normal' });
    });

    it('builds the slice from the hits that are left', () => {
      const result = slice([
        field('Mutation', 'rotateApiKey'),
        field('Query', 'exchangeRate'),
        type('ApiKey'),
      ]);

      expect(result.included).toEqual([field('Query', 'exchangeRate')]);
      expect(result.omitted).toEqual([field('Mutation', 'rotateApiKey'), type('ApiKey')]);
      expect(result.sdl).toEqual(slice([field('Query', 'exchangeRate')]).sdl);
    });

    it('shows only the visible fields of a root type asked for as a type', () => {
      const result = slice([type('Mutation')], { budget: 60_000, maxFields: 250 });

      expect(fieldNames(built(result), 'Mutation')).toEqual([
        'updateCharge',
        'updateChargeTags',
        'deleteCharge',
        'uploadDocument',
      ]);
      for (const name of HIDDEN_NAMES) {
        expect(mentions(result.sdl, name), name).toBe(false);
      }
    });

    it('reaches a type that hidden and visible fields share through the visible one', () => {
      // mergeBusinesses (hidden) and allBusinesses both return Business.
      const result = slice([type('Business')]);

      expect(fieldNames(built(result), 'Query')).toEqual(['allBusinesses']);
      expect(result.sdl).not.toContain('type Mutation');
    });
  });

  describe('budget', () => {
    it('keeps the first hit even when it does not fit, and nothing after it', () => {
      const hits = [field('Query', 'allCharges'), field('Query', 'exchangeRate')];
      const result = slice(hits, { budget: 500 });

      expect(result.sdl.length).toBeGreaterThan(500);
      expect(result.included).toEqual([hits[0]]);
      expect(result.omitted).toEqual([hits[1]]);
      expect(sliceProblems(result.sdl)).toEqual([]);
    });

    it('prints an oversized first hit without the descriptions of its context', () => {
      const result = slice([field('Query', 'allCharges')], { budget: 500 });

      expect(result.sdl).toContain('All charges of the business, newest first.');
      expect(result.sdl).not.toContain('"What allCharges can be narrowed down by."');
    });

    it('skips a hit that does not fit and goes on to the next one that does', () => {
      const small = field('Query', 'exchangeRate');
      const big = field('Query', 'allCharges');
      const alsoSmall = field('Query', 'legacySummary');
      const budget = slice([small, alsoSmall]).sdl.length + 50;

      const result = slice([small, big, alsoSmall], { budget });

      expect(result.included).toEqual([small, alsoSmall]);
      expect(result.omitted).toEqual([big]);
      expect(result.sdl.length).toBeLessThanOrEqual(budget);
    });

    it('stops trying once three hits did not fit: what comes after is omitted unseen', () => {
      const small = field('Query', 'exchangeRate');
      const alsoSmall = field('Query', 'legacySummary');
      const big = [field('Query', 'allCharges'), field('Query', 'vatReport'), type('WideReport')];
      const budget = slice([small, alsoSmall]).sdl.length + 50;

      const result = slice([small, ...big, alsoSmall], { budget });

      // `alsoSmall` would have fitted, as the test above shows.
      expect(result.included).toEqual([small]);
      expect(result.omitted).toEqual([...big, alsoSmall]);
    });

    it('fills what is left of the budget with the types the hits return', () => {
      const shallow = slice([field('Query', 'charge')], { deepen: false });
      const deep = slice([field('Query', 'charge')], { budget: 60_000 });

      expect(fieldNames(built(shallow), 'Transaction')).toEqual(['id']);
      expect(fieldNames(built(deep), 'Transaction')).toEqual(fieldNames(schema, 'Transaction'));
      expect(deep.sdl.length).toBeGreaterThan(shallow.sdl.length);
      expect(deep.included).toEqual(shallow.included);
    });

    it('stops at what the hits return: a type two steps away stays a name', () => {
      const deep = built(slice([field('Query', 'charge')], { budget: 60_000 }));

      expect(fieldNames(deep, 'Transaction')).toEqual(fieldNames(schema, 'Transaction'));
      // Charge.transactions → Transaction.account → FinancialAccount.
      expect(fieldNames(deep, 'FinancialAccount').length).toBeLessThan(
        fieldNames(schema, 'FinancialAccount').length,
      );
    });

    it('never goes over the budget to do so, and never shows less of the schema', () => {
      const shallow = slice([field('Query', 'charge')], { deepen: false });
      const shallowTypes = definedTypeNames(buildSchema(shallow.sdl));
      for (const extra of [0, 50, 200, 600, 1500, 4000]) {
        const budget = shallow.sdl.length + extra;
        const result = slice([field('Query', 'charge')], { budget });

        expect(result.sdl.length, `budget ${budget}`).toBeLessThanOrEqual(budget);
        expect(definedTypeNames(buildSchema(result.sdl))).toEqual(
          expect.arrayContaining(shallowTypes),
        );
      }
    });

    it('never gives up descriptions to show one more type in full', () => {
      // A little room left is not spent by switching the slice to its terse form: a larger
      // budget never gives a slice that says less about what it shows.
      const shallow = slice([field('Query', 'charge')], { deepen: false });
      const deeper = slice([field('Query', 'charge')], { budget: shallow.sdl.length + 50 });

      expect(shallow.sdl).toContain('"Free-text note the user wrote about the charge."');
      expect(deeper.sdl).toContain('"Free-text note the user wrote about the charge."');
      expect(deeper.sdl.length).toBeLessThanOrEqual(shallow.sdl.length + 50);
      // Transaction in full takes more than 50 characters. Before, the slice gave up its
      // descriptions to make that room.
      expect(fieldNames(buildSchema(deeper.sdl), 'Transaction')).toEqual(['id']);

      // With the room for it, the type is shown in full next to the same descriptions.
      const roomier = slice([field('Query', 'charge')], { budget: shallow.sdl.length + 2500 });
      expect(roomier.sdl).toContain('"Free-text note the user wrote about the charge."');
      expect(roomier.sdl.length).toBeLessThanOrEqual(shallow.sdl.length + 2500);
      expect(fieldNames(buildSchema(roomier.sdl), 'Transaction')).toEqual(
        fieldNames(schema, 'Transaction'),
      );
    });

    it('leaves a later hit out, and says so, when it only fits without descriptions', () => {
      const alone = slice([field('Query', 'charge')], { deepen: false });
      const both = slice([field('Query', 'charge'), field('Query', 'vatReport')], {
        budget: alone.sdl.length + 50,
        deepen: false,
      });

      expect(both.included).toEqual([field('Query', 'charge')]);
      expect(both.omitted).toEqual([field('Query', 'vatReport')]);
      expect(both.sdl).toContain('"Free-text note the user wrote about the charge."');
    });

    it('grows with the budget for the same hits, up to the whole of what they reach', () => {
      const hits = [field('Query', 'allCharges'), field('Query', 'vatReport'), type('Invoice')];
      const sizes = [2000, 8000, 20_000, 60_000].map(budget => slice(hits, { budget }).sdl.length);

      for (let i = 1; i < sizes.length; i += 1) {
        expect(sizes[i]!).toBeGreaterThanOrEqual(sizes[i - 1]!);
      }
    });
  });

  describe('a field that comes with a ready-made operation', () => {
    const summarized = new Set(['Query.allCharges']);
    const hits = [field('Query', 'allCharges')];

    it('is described by a sentence: the operation says the rest', () => {
      const plain = slice(hits, { deepen: false });
      const described = slice(hits, { summarized, deepen: false });

      expect(plain.sdl).toContain('Filter by tags, dates, status or missing');
      expect(described.sdl).toContain('"All charges of the business, newest first."');
      expect(described.sdl).not.toContain('Filter by tags, dates, status or missing');
    });

    it('shows what is sent whole, and what is returned only as a name', () => {
      const described = built(slice(hits, { summarized, deepen: false }));

      expect(argNames(described, 'Query', 'allCharges')).toEqual(['filters', 'page', 'limit']);
      expect(fieldNames(described, 'ChargeFilter')).toEqual(fieldNames(schema, 'ChargeFilter'));
      // The page and the charge on it are there to be valid, not to be read.
      expect(fieldNames(described, 'PaginatedCharges')).toEqual(['nodes']);
      expect(fieldNames(described, 'Charge')).toEqual(['id']);
      // The same field without an operation brings the charge with it.
      expect(fieldNames(built(slice(hits, { deepen: false })), 'Charge')).toContain(
        'userDescription',
      );
    });

    it('shows what is returned when there is room for it, through the page that wraps it', () => {
      const roomy = built(slice(hits, { summarized, budget: 60_000 }));

      expect(fieldNames(roomy, 'PaginatedCharges')).toEqual(['nodes', 'pageInfo']);
      expect(fieldNames(roomy, 'Charge')).toContain('userDescription');
    });

    it('goes by the coordinate: another field of the slice is not affected', () => {
      const result = slice([field('Query', 'charge'), ...hits], { summarized, deepen: false });

      expect(fieldNames(built(result), 'Charge')).toContain('userDescription');
    });
  });

  describe('hits that must not be left out', () => {
    const hits = [type('Charge'), type('Business')];

    it('says less to keep a hit the caller named', () => {
      const alone = slice([hits[0]!], { budget: 60_000, deepen: false });
      // Room for the first with all its descriptions, and for little else.
      const budget = alone.sdl.length + 50;
      const searched = slice(hits, { budget, deepen: false });
      const named = slice(hits, { budget, deepen: false, pinned: 2 });

      expect(searched.form).toBe('normal');
      expect(searched.omitted).toEqual([hits[1]]);
      expect(named.form).toBe('call');
      expect(named.omitted).toEqual([]);
      expect(named.sdl.length).toBeLessThanOrEqual(budget * 1.5);
      expect(sliceProblems(named.sdl)).toEqual([]);
    });

    it('keeps it as names and types however far that is over the budget', () => {
      const tiny = slice(hits, { budget: 600, deepen: false, pinned: 2 });

      expect(tiny.form).toBe('terse');
      expect(tiny.omitted).toEqual([]);
      expect(tiny.sdl.length).toBeGreaterThan(600 * 1.5);
      expect(sliceProblems(tiny.sdl)).toEqual([]);
    });

    it('keeps the best match of another intent only near the budget', () => {
      const three = [...hits, type('VatReport')];
      const options = { deepen: false, pinned: 1, leading: 2 };
      const near = slice(three, { ...options, budget: 2500 });
      const far = slice(three, { ...options, budget: 1500 });

      // One and a half times the budget is as far as it goes, with what is sent still described.
      expect(near.form).toBe('call');
      expect(near.omitted).toEqual([]);
      expect(near.sdl.length).toBeGreaterThan(2500);
      expect(near.sdl.length).toBeLessThanOrEqual(2500 * 1.5);
      // Past that even as names and types, it is left out and reported.
      expect(far.form).toBe('terse');
      expect(far.included).toEqual([three[0]]);
      expect(far.omitted).toEqual([three[1], three[2]]);
    });

    it('never drops the hit before them to make room', () => {
      for (const budget of [300, 600, 1200, 2400, 4800]) {
        const result = slice(hits, { budget, deepen: false, pinned: 1, leading: 1 });

        expect(result.included[0], `budget ${budget}`).toEqual(hits[0]);
      }
    });
  });

  describe('saying less', () => {
    const hits = [field('Query', 'allCharges')];
    const roomy = slice(hits, { budget: 60_000, deepen: false });
    const tight = slice(hits, { budget: roomy.sdl.length - 200, deepen: false });
    const tiny = slice(hits, { budget: 500, deepen: false });

    it('leaves out a field that leads to a wrapper around stubs, and the wrapper', () => {
      // Charge.ledger → Ledger, which is shown by `records` alone → LedgerRecord by its id.
      expect(fieldNames(built(roomy), 'Ledger')).toEqual(['records']);
      expect(fieldNames(built(tight), 'Charge')).not.toContain('ledger');
      expect(built(tight).getType('Ledger')).toBeUndefined();
      expect(built(tight).getType('LedgerRecord')).toBeUndefined();
    });

    it('names fewer of the fields it left out, and none when it is down to names and types', () => {
      expect(tight.form).toBe('call');
      expect(tight.sdl).toContain(
        '# 4 more fields (transactions, documents, ledger, owner): ask for the coordinate "Charge" to see all',
      );
      expect(tiny.form).toBe('terse');
      expect(tiny.sdl).toContain('# 4 more fields: ask for the coordinate "Charge" to see all');
    });

    it('names at most five of them for a type that is only context', () => {
      const wide = slice([field('Query', 'wideReport')], { budget: 60_000, deepen: false });
      const narrow = slice([field('Query', 'wideReport')], { budget: 700, deepen: false });
      const listed = (sdl: string) =>
        [...sdl.matchAll(/# \d+ more \w+ \(([^)]*)\)/g)].map(
          match => match[1]!.split(', ').filter(name => name !== '…').length,
        );

      expect(narrow.form).not.toBe('normal');
      expect(Math.max(0, ...listed(narrow.sdl))).toBeLessThanOrEqual(5);
      expect(Math.max(0, ...listed(wide.sdl))).toBeLessThanOrEqual(12);
    });

    it('says which types implement an interface only where there is room, or it was asked for', () => {
      const context = [field('Query', 'financialEntity')];
      const withRoom = slice(context, { budget: 60_000, deepen: false });
      const without = slice(context, { budget: 400, deepen: false });
      const asked = slice([type('FinancialEntity')], { budget: 400, deepen: false });

      expect(withRoom.sdl).toContain('# implemented by');
      expect(without.form).not.toBe('normal');
      expect(without.sdl).not.toContain('# implemented by');
      expect(asked.form).not.toBe('normal');
      expect(asked.sdl).toContain('# implemented by Business, TaxCategory');
    });
  });

  describe('arguments below the roots', () => {
    it('names the input type of one without spelling it out', () => {
      const result = slice([type('Business')]);
      const sliced = built(result);

      expect(argNames(sliced, 'Business', 'charges')).toEqual([
        'filters',
        'limit',
        'includeArchived',
      ]);
      // The filter of a nested field is not what was asked about: one field, and the rest named.
      expect(fieldNames(sliced, 'ChargeFilter')).toEqual(['byTags']);
      expect(result.sdl).toContain(
        '# 8 more fields (byBusinesses, fromDate, toDate, status, withMissingInfo, sortBy, amount, and): ask for the coordinate "ChargeFilter" to see all',
      );
    });

    it('spells it out for a root field of the same slice', () => {
      const sliced = built(slice([type('Business'), field('Query', 'allCharges')]));

      expect(fieldNames(sliced, 'ChargeFilter')).toEqual(fieldNames(schema, 'ChargeFilter'));
    });

    it('spells it out for the nested field itself, when that is what was asked for', () => {
      const sliced = built(slice([field('Business', 'charges')]));

      expect(fieldNames(sliced, 'ChargeFilter')).toEqual(fieldNames(schema, 'ChargeFilter'));
    });
  });

  describe('open questions', () => {
    // A slice built for a mutation alone has no `type Query`, so `validateSchema` (and with it
    // `validate`, `execute` and every tool that asserts a valid schema before using one) refuses
    // it: "Query root type must be provided." Everything else about it is in order. Whether a
    // slice should then carry a query field, and which, is a design decision; until it is made
    // the property tests above set this one problem aside.
    it.fails('gives a mutation alone a slice that is a valid schema on its own', () => {
      const result = slice([field('Mutation', 'deleteCharge')]);

      expect(result.included).toHaveLength(1);
      expect(sliceProblems(result.sdl)).toEqual([]);
    });

    it('gives a mutation alone a slice that is valid apart from the missing query type', () => {
      const result = slice([field('Mutation', 'deleteCharge')]);

      expect(sliceProblems(result.sdl)).toEqual([MISSING_QUERY_ROOT]);
      expect(result.sdl).not.toContain('type Query');
    });
  });
});
