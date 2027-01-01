import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  buildSchema,
  isInterfaceType,
  isObjectType,
  parse,
  type GraphQLInputObjectType,
  type GraphQLObjectType,
  type GraphQLSchema,
} from 'graphql';
import { describe, expect, it, vi } from 'vitest';
import { agentAccess } from '../../src/agent-access.js';
import { agentDirectiveOfMutation } from '../../src/agent-directive.js';
import {
  coordinateOf,
  SchemaSearch,
  type Note,
  type SchemaSearchOptions,
  type SchemaSearchResult,
} from '../../src/schema-search/schema-search.js';
import {
  agentVisibility,
  buildFixtureSchema,
  HIDDEN_MUTATIONS,
  HIDDEN_ONLY_TYPES,
  UNREACHABLE_TYPES,
} from './fixture-schema.js';
import {
  MISSING_QUERY_ROOT,
  sliceProblems,
  sliceProblemsBesidesMissingQuery,
  subsetProblems,
} from './slice-checks.js';

const schema = buildFixtureSchema();

function createSearch(options: SchemaSearchOptions = {}): SchemaSearch {
  return new SchemaSearch(schema, {
    isVisible: agentVisibility(schema),
    printedDirectives: ['agent'],
    ...options,
  });
}

const search = createSearch();

const HIDDEN_NAMES = [...HIDDEN_MUTATIONS, ...HIDDEN_ONLY_TYPES, ...UNREACHABLE_TYPES];
const mentions = (sdl: string, name: string) => new RegExp(`\\b${name}\\b`).test(sdl);

function fieldNames(sdl: string | null, typeName: string): string[] {
  const type = buildSchema(sdl ?? '').getType(typeName);
  if (!type || !('getFields' in type)) {
    throw new Error(`${typeName} is not in the slice`);
  }
  return Object.keys(type.getFields());
}

/** Everything wrong with a search result, measured against the schema it was made from. */
function resultProblems(
  result: SchemaSearchResult,
  budget: number,
  full: GraphQLSchema = schema,
  hidden: readonly string[] = HIDDEN_NAMES,
  /** How far a slice may go: past the budget for what was named, or for several intents. */
  limit: number = budget,
): string[] {
  const problems: string[] = [];
  if ((result.sdl === null) !== (result.coordinates.length === 0)) {
    problems.push('sdl and coordinates disagree about whether there is a slice');
  }
  if (result.sdl === null) {
    return problems;
  }
  const invalid = sliceProblemsBesidesMissingQuery(result.sdl);
  problems.push(...invalid);
  if (!invalid.length) {
    problems.push(...subsetProblems(buildSchema(result.sdl), full));
  }
  if (result.sdl.length > limit && result.coordinates.length > 1) {
    problems.push(`${result.sdl.length} characters for a budget of ${budget}`);
  }
  for (const name of hidden) {
    if (mentions(result.sdl, name)) {
      problems.push(`mentions ${name}, which is hidden`);
    }
  }
  return problems;
}

const INTENTS = [
  'charges missing documents',
  'VAT report for a month',
  "update a charge's tags",
  'ledger records of a charge',
  'business trip expenses',
  'salary records',
  'exchange rate for a date',
  'bank transactions by date',
  'list businesses',
  'upload an invoice',
  'delete a charge',
  'who was paid',
  'documents of a charge',
  'search everything',
  'sort charges by amount',
  'flight class',
  'tax categories',
  'wide report columns',
  'currency',
  'merge businesses',
  'rotate the api key',
  'feature flags',
];

describe('SchemaSearch', () => {
  describe('intents', () => {
    it.each([
      ['VAT report for a month', 'Query.vatReport'],
      ["update a charge's tags", 'Mutation.updateChargeTags'],
      ['ledger records of a charge', 'Query.ledgerRecords'],
      ['business trip expenses', 'Query.allBusinessTrips'],
      ['salary records', 'Query.salaryRecords'],
      ['exchange rate for a date', 'Query.exchangeRate'],
      ['bank transactions by date', 'Query.transactionsByDate'],
      ['list businesses', 'Query.allBusinesses'],
      ['upload an invoice', 'Mutation.uploadDocument'],
      ['delete a charge', 'Mutation.deleteCharge'],
      ['transactionsByDate', 'Query.transactionsByDate'],
      ['VATREPORT', 'Query.vatReport'],
    ])('answers "%s" with %s first', (intent, coordinate) => {
      const result = search.search({ intents: [intent] });

      expect(result.coordinates[0]).toBe(coordinate);
      expect(result.sdl).toContain(coordinate.split('.')[1]);
      expect(result.unknown).toEqual([]);
    });

    it('finds a root field by what its filter can do', () => {
      // With room for more than the best match, which is the filter field itself.
      const found = (intent: string) =>
        search.search({ intents: [intent], budget: 8000 }).coordinates;

      expect(found('charges with missing info')).toContain('Query.allCharges');
      expect(found('charges by tags')).toContain('Query.allCharges');
    });

    it('drops matches that score far under the best one', () => {
      // Six candidates are looked at per intent; one stands out here.
      expect(search.search({ intents: ['exchange rate for a date'] }).coordinates).toEqual([
        'Query.exchangeRate',
      ]);
    });

    it('returns no slice when nothing matches', () => {
      expect(search.search({ intents: ['zzzz qqqq'] })).toEqual({
        sdl: null,
        coordinates: [],
        operations: [],
        related: [],
        notes: [],
        unknown: [],
        omitted: [],
      });
    });

    it('returns no slice for a request with nothing in it', () => {
      const nothing = {
        sdl: null,
        coordinates: [],
        operations: [],
        related: [],
        notes: [],
        unknown: [],
        omitted: [],
      };

      expect(search.search({})).toEqual(nothing);
      expect(search.search({ intents: [], coordinates: [] })).toEqual(nothing);
      expect(search.search({ intents: ['', '   ', 'the of and'] })).toEqual(nothing);
    });

    it('gives each intent its best match before any intent gets its second', () => {
      const { coordinates } = search.search({
        intents: ['salary records', 'exchange rate for a date', 'VAT report for a month'],
      });

      expect(coordinates.slice(0, 3)).toEqual([
        'Query.salaryRecords',
        'Query.exchangeRate',
        'Query.vatReport',
      ]);
    });

    it('lists what two intents both find once', () => {
      const { coordinates } = search.search({
        intents: ['salary records', 'salary records of a month'],
      });

      expect(new Set(coordinates).size).toBe(coordinates.length);
      expect(coordinates[0]).toBe('Query.salaryRecords');
    });

    it('gives the same answer every time', () => {
      const request = { intents: ['charges missing documents', 'list businesses'], budget: 6000 };

      expect(search.search(request)).toEqual(search.search(request));
      expect(createSearch().search(request)).toEqual(search.search(request));
    });

    it('does not find deprecated fields', () => {
      for (const intent of ['old charges', 'oldCharges', 'oldTags', 'old tags']) {
        const { coordinates } = search.search({ intents: [intent] });

        expect(coordinates).not.toContain('Query.oldCharges');
        expect(coordinates).not.toContain('Charge.oldTags');
      }
    });

    it('does not find deprecated input fields or arguments', () => {
      for (const intent of ['legacy note', 'legacyNote', 'legacy name', 'legacyName']) {
        const { coordinates, sdl } = search.search({ intents: [intent] });

        expect(coordinates).not.toContain('UpdateChargeInput.legacyNote');
        expect(sdl ?? '').not.toContain('legacyNote');
        expect(sdl ?? '').not.toContain('legacyName');
      }
    });

    it('prints @agent on the mutations it finds, when told to print it', () => {
      const result = search.search({ intents: ['delete a charge'] });

      expect(result.sdl).toContain(
        'deleteCharge(chargeId: UUID!): Boolean! @agent(destructive: true)',
      );
      expect(result.sdl).toContain('directive @agent(');
      expect(
        createSearch({ printedDirectives: [] }).search({ intents: ['delete a charge'] }).sdl,
      ).not.toContain('@agent');
    });
  });

  describe('synonyms', () => {
    it('finds a schema word by a word callers use for it', () => {
      const withSynonyms = createSearch({ synonyms: { payroll: ['salary'] } });

      expect(search.search({ intents: ['payroll'] }).sdl).toBeNull();
      expect(withSynonyms.search({ intents: ['payroll'] }).coordinates[0]).toBe(
        'Query.salaryRecords',
      );
    });

    it('goes by the stem of the word, on both sides', () => {
      const withSynonyms = createSearch({ synonyms: { vendors: ['businesses'] } });

      expect(withSynonyms.search({ intents: ['vendor'] }).coordinates).toContain(
        'Query.allBusinesses',
      );
      expect(withSynonyms.search({ intents: ['all the vendors'] }).coordinates).toContain(
        'Query.allBusinesses',
      );
    });

    it('takes an identifier as a synonym', () => {
      const withSynonyms = createSearch({ synonyms: { fx: ['exchangeRate'] } });

      expect(withSynonyms.search({ intents: ['fx'] }).coordinates).toEqual(['Query.exchangeRate']);
    });

    it("ranks the caller's own word over its synonym", () => {
      // salaryRecords and ledgerRecords are alike in everything but the word.
      const withSynonyms = createSearch({ synonyms: { salary: ['ledger'], ledger: ['salary'] } });

      expect(withSynonyms.search({ intents: ['salary'] }).coordinates[0]).toBe(
        'Query.salaryRecords',
      );
      expect(withSynonyms.search({ intents: ['ledger records'] }).coordinates[0]).toBe(
        'Query.ledgerRecords',
      );
    });
  });

  describe('coordinates', () => {
    it('looks a type up by name and shows it whole', () => {
      const result = search.search({ coordinates: ['Charge'] });

      expect(result.coordinates).toEqual(['Charge']);
      expect(result.unknown).toEqual([]);
      expect(fieldNames(result.sdl, 'Charge')).toEqual(
        Object.keys(
          (schema.getType('Charge') as never as { getFields(): object }).getFields(),
        ).filter(name => name !== 'oldTags'),
      );
      expect(fieldNames(result.sdl, 'Query')).toEqual(['charge']);
    });

    it('looks a field up, on a root type and below', () => {
      const root = search.search({ coordinates: ['Query.allCharges'] });
      const nested = search.search({ coordinates: ['Charge.ledger'] });
      const onInterface = search.search({ coordinates: ['Document.file'] });

      expect(root.coordinates).toEqual(['Query.allCharges']);
      expect(fieldNames(root.sdl, 'Query')).toEqual(['allCharges']);
      expect(nested.coordinates).toEqual(['Charge.ledger']);
      expect(fieldNames(nested.sdl, 'Charge')).toContain('ledger');
      expect(onInterface.coordinates).toEqual(['Document.file']);
      expect(onInterface.sdl).toContain('file(format: FileFormat = PDF): String');
    });

    it('looks a mutation that agents may use up', () => {
      const result = search.search({ coordinates: ['Mutation.updateCharge'] });

      expect(result.coordinates).toEqual(['Mutation.updateCharge']);
      expect(result.sdl).toContain(
        'updateCharge(chargeId: UUID!, fields: UpdateChargeInput!): UpdateChargeResult! @agent',
      );
      expect(result.sdl).toContain('union UpdateChargeResult = Charge | CommonError');
    });

    it('looks an enum value up', () => {
      const result = search.search({ coordinates: ['Currency.USD'] });

      expect(result.coordinates).toEqual(['Currency.USD']);
      expect(result.sdl).toMatch(/enum Currency \{[^}]*\bUSD\b[^}]*\}/);
    });

    it('looks an input field up', () => {
      const result = search.search({ coordinates: ['ChargeFilter.withMissingInfo'] });

      expect(result.coordinates).toEqual(['ChargeFilter.withMissingInfo']);
      expect(result.sdl).toContain('withMissingInfo: Boolean = false');
      // With the argument that takes the input type.
      expect(result.sdl).toContain('allCharges(');
    });

    it('looks a deprecated field up, which searching never returns', () => {
      const result = search.search({ coordinates: ['Charge.oldTags', 'Query.oldCharges'] });

      expect(result.coordinates).toEqual(['Charge.oldTags', 'Query.oldCharges']);
      expect(result.sdl).toContain('oldTags: [String!] @deprecated(reason: "Use tags.")');
      expect(result.sdl).toContain('@deprecated(reason: "Use allCharges.")');
    });

    it('looks a deprecated input field up, with the reason it is deprecated', () => {
      const result = search.search({ coordinates: ['UpdateChargeInput.legacyNote'] });

      expect(result.coordinates).toEqual(['UpdateChargeInput.legacyNote']);
      expect(result.sdl).toContain(
        'legacyNote: String @deprecated(reason: "Ignored. Use userDescription.")',
      );
    });

    it('ignores white space around a coordinate', () => {
      expect(search.search({ coordinates: ['  Charge.ledger '] }).coordinates).toEqual([
        'Charge.ledger',
      ]);
    });

    it.each([
      ['a type that does not exist', 'Nope'],
      ['a field that does not exist', 'Charge.nope'],
      ['a field of a type that does not exist', 'Nope.id'],
      ['an enum value in the wrong case', 'Currency.usd'],
      ['a hidden mutation', 'Mutation.mergeBusinesses'],
      ['a type only a hidden mutation returns', 'ApiKey'],
      ['a field of such a type', 'ApiKey.secret'],
      ['a value of an enum only a hidden mutation takes', 'MergeStrategy.KEEP_TARGET'],
      ['a field of an input type only a hidden mutation takes', 'RotateApiKeyInput.name'],
      ['a type no field uses', 'AccessLevel'],
      ['an introspection type', '__Schema'],
      ['an introspection field', 'Query.__typename'],
      ['a coordinate with three parts', 'Charge.ledger.records'],
      ['an argument coordinate', 'Query.allCharges(filters:)'],
      ['a directive coordinate', '@agent'],
      ['an empty type name', '.id'],
      ['a member of a scalar', 'UUID.value'],
      ['a member of a union', 'SearchResult.Charge'],
      ['an operation that is not in the catalog', 'operation:Nope'],
    ])('reports %s as unknown', (_label, coordinate) => {
      expect(search.search({ coordinates: [coordinate] })).toEqual({
        sdl: null,
        coordinates: [],
        operations: [],
        related: [],
        notes: [],
        unknown: [coordinate],
        omitted: [],
      });
    });

    it.each(['Query', 'Mutation'])('lists the fields of %s when it is asked for by name', root => {
      const result = search.search({ coordinates: [root], budget: 60_000 });

      expect(result.unknown).toEqual([]);
      expect(result.coordinates).toEqual([root]);
      const listed = Object.keys(
        (buildSchema(result.sdl!).getType(root) as GraphQLObjectType).getFields(),
      );
      const all = Object.keys((schema.getType(root) as GraphQLObjectType).getFields());
      const hidden: readonly string[] = HIDDEN_MUTATIONS;
      const allowed = all.filter(name => !hidden.includes(name));
      // Everything an agent may use, and nothing it may not.
      expect(listed.length).toBeGreaterThan(1);
      expect([...listed].sort()).toEqual(
        allowed.filter(name => listed.includes(name) || root === 'Mutation').sort(),
      );
      expect(listed.filter(name => hidden.includes(name))).toEqual([]);
    });

    it('serves the coordinates it knows and reports the rest, in the order asked', () => {
      const result = search.search({
        coordinates: ['Nope', 'Currency', 'Mutation.rotateApiKey', 'Query.exchangeRate', 'ApiKey'],
      });

      expect(result.coordinates).toEqual(['Currency', 'Query.exchangeRate']);
      expect(result.unknown).toEqual(['Nope', 'Mutation.rotateApiKey', 'ApiKey']);
      for (const name of HIDDEN_NAMES) {
        expect(mentions(result.sdl!, name), name).toBe(false);
      }
    });

    it('puts what was asked for by name ahead of what was searched for', () => {
      const result = search.search({
        intents: ['salary records'],
        coordinates: ['Currency.USD', 'Query.exchangeRate'],
      });

      expect(result.coordinates.slice(0, 3)).toEqual([
        'Currency.USD',
        'Query.exchangeRate',
        'Query.salaryRecords',
      ]);
    });

    it('lists a coordinate once, however often it is asked for or found', () => {
      const result = search.search({
        intents: ['exchange rate for a date'],
        coordinates: ['Query.exchangeRate', 'Query.exchangeRate', ' Query.exchangeRate'],
      });

      expect(result.coordinates).toEqual(['Query.exchangeRate']);
    });

    it('shows a wide type whole when asked for by name, and capped when found by searching', () => {
      const all = Object.keys(
        (schema.getType('WideReport') as never as { getFields(): object }).getFields(),
      );
      const byName = search.search({ coordinates: ['WideReport'], budget: 60_000 });
      const bySearch = search.search({ intents: ['wide report columns'], budget: 60_000 });

      expect(all).toHaveLength(74);
      expect(fieldNames(byName.sdl, 'WideReport')).toEqual(all);
      expect(byName.sdl).not.toContain('"WideReport" to see all');
      expect(fieldNames(bySearch.sdl, 'WideReport')).toEqual(all.slice(0, 60));
      expect(bySearch.sdl).toMatch(
        /# 14 more fields \([\w, ]+, …\): ask for the coordinate "WideReport" to see all/,
      );
    });

    it('names coordinates the way they are asked for', () => {
      expect(coordinateOf({ kind: 'type', typeName: 'Charge' })).toBe('Charge');
      expect(coordinateOf({ kind: 'field', typeName: 'Query', fieldName: 'charge' })).toBe(
        'Query.charge',
      );
      expect(coordinateOf({ kind: 'inputField', typeName: 'ChargeFilter', fieldName: 'and' })).toBe(
        'ChargeFilter.and',
      );
      expect(coordinateOf({ kind: 'enumValue', typeName: 'Currency', valueName: 'USD' })).toBe(
        'Currency.USD',
      );
    });

    it('resolves every coordinate it returns', () => {
      for (const intent of INTENTS) {
        const { coordinates } = search.search({ intents: [intent] });
        const again = search.search({ coordinates });

        expect(again.unknown, intent).toEqual([]);
        // The first is always shown; the rest only as far as the budget goes.
        expect(again.coordinates[0], intent).toBe(coordinates[0]);
      }
    });

    // Asking for a built-in scalar prints `scalar String` with the specification's description
    // and whichever field happens to use a string first. Valid, and of no use to anyone; it
    // could be reported as unknown instead. Left as it is: a design decision.
    it.fails('reports a built-in scalar as unknown', () => {
      expect(search.search({ coordinates: ['String'] })).toMatchObject({
        sdl: null,
        unknown: ['String'],
      });
    });
  });

  describe('what agents may not use', () => {
    it.each([
      'merge businesses',
      'mergeBusinesses',
      'merge strategy keep target',
      'rotate the api key',
      'rotateApiKey',
      'api key secret',
      'api key audit',
      'feature flag',
      'setFeatureFlag',
      'access level',
      'platform operators only',
      'revoke the old api key',
    ])('never shows a hidden mutation or its types for "%s"', intent => {
      const result = search.search({ intents: [intent], budget: 60_000 });

      for (const name of HIDDEN_NAMES) {
        expect(
          result.coordinates.some(coordinate => mentions(coordinate, name)),
          name,
        ).toBe(false);
        expect(mentions(result.sdl ?? '', name), name).toBe(false);
      }
    });

    it('shows them to a search that hides nothing', () => {
      const open = new SchemaSearch(schema);

      expect(open.search({ intents: ['rotate the api key'] }).coordinates[0]).toBe(
        'Mutation.rotateApiKey',
      );
      expect(open.search({ coordinates: ['ApiKey'] }).unknown).toEqual([]);
    });

    describe('below the root fields', () => {
      const closed = createSearch({
        isVisible: agentAccess(schema, {
          closedFields: new Set(['Transaction.sourceDescription', 'Charge.validation']),
        }),
      });

      it.each([
        'source description of a transaction',
        'sourceDescription',
        'Transaction.sourceDescription',
        'bank and card transactions of a charge',
        'validate a charge',
      ])('never shows a closed field for "%s"', intent => {
        const open = search.search({ intents: [intent], budget: 60_000 });
        const result = closed.search({ intents: [intent], budget: 60_000 });

        expect(open.sdl).toMatch(/\b(sourceDescription|validation)\b/);
        for (const name of ['sourceDescription', 'validation', 'ChargeValidation']) {
          expect(
            result.coordinates.some(coordinate => mentions(coordinate, name)),
            name,
          ).toBe(false);
          expect(mentions(result.sdl ?? '', name), name).toBe(false);
        }
        expect(resultProblems(result, 60_000)).toEqual([]);
      });

      it('does not find a type by the name of a field it no longer shows', () => {
        const intent = 'sourceDescription';

        expect(search.search({ intents: [intent] }).coordinates).toContain('Transaction');
        expect(closed.search({ intents: [intent] }).coordinates).not.toContain('Transaction');
      });

      it('reports a closed field as unknown, and the types only it leads to', () => {
        const coordinates = [
          'Transaction.sourceDescription',
          'Charge.validation',
          'ChargeValidation',
          'Transaction.amount',
        ];

        expect(closed.search({ coordinates })).toMatchObject({
          coordinates: ['Transaction.amount'],
          unknown: ['Transaction.sourceDescription', 'Charge.validation', 'ChargeValidation'],
        });
      });
    });

    it('shows the mutations marked @agent, whatever the arguments of the mark', () => {
      for (const name of ['updateCharge', 'updateChargeTags', 'deleteCharge', 'uploadDocument']) {
        expect(search.search({ coordinates: [`Mutation.${name}`] }).unknown).toEqual([]);
      }
    });
  });

  describe('reading and changing', () => {
    const lead = (intent: string, from: SchemaSearch = search) =>
      from.search({ intents: [intent] }).coordinates[0];

    it('leads with a mutation for an intent that opens with a verb of change', () => {
      expect(lead('delete a charge')).toBe('Mutation.deleteCharge');
      expect(lead('how do I delete a charge')).toBe('Mutation.deleteCharge');
      expect(lead("update a charge's tags")).toBe('Mutation.updateChargeTags');
    });

    it('leads with a query for an intent that reads', () => {
      for (const intent of ['charges and their tags', 'documents of a charge', 'charge']) {
        expect(lead(intent), intent).not.toMatch(/^Mutation\./);
      }
    });

    it('takes the verbs of change from the mutations the schema has', () => {
      // "rotate" is in no list of common verbs: `rotateApiKey` puts it there.
      const open = new SchemaSearch(schema);

      expect(lead('rotate the api key', open)).toBe('Mutation.rotateApiKey');
    });

    it('treats an intent that says "mutation" as one that changes', () => {
      expect(lead('mutation for charge tags')).toBe('Mutation.updateChargeTags');
    });
  });

  describe('properties of every result', () => {
    const BUDGETS = [500, 1200, 3000, 8000, 20_000, 60_000];

    it('is a valid slice of the schema within the budget, for each intent at each budget', () => {
      const problems: string[] = [];
      for (const intent of INTENTS) {
        for (const budget of BUDGETS) {
          const result = search.search({ intents: [intent], budget });
          problems.push(
            ...resultProblems(result, budget).map(
              problem => `"${intent}" at ${budget}: ${problem}`,
            ),
          );
        }
      }
      expect(problems.slice(0, 10)).toEqual([]);
    });

    it('is so for several intents and coordinates at once', () => {
      const problems: string[] = [];
      const coordinates = ['Charge', 'Document.file', 'Currency.GBP', 'ChargeFilter.and', 'Nope'];
      for (let start = 0; start < INTENTS.length; start += 1) {
        for (const budget of BUDGETS) {
          const intents = [0, 5, 11].map(offset => INTENTS[(start + offset) % INTENTS.length]!);
          const request = { intents, coordinates: coordinates.slice(start % 5), budget };
          // Named definitions are kept up to 30,000 characters whatever the budget, and the
          // best match of each further intent up to half as much again as the budget.
          const limit = Math.max(30_000, budget * 1.5);
          problems.push(
            ...resultProblems(search.search(request), budget, schema, HIDDEN_NAMES, limit).map(
              problem => `${JSON.stringify(request)}: ${problem}`,
            ),
          );
        }
      }
      expect(problems.slice(0, 10)).toEqual([]);
    });

    it('is so for every root field and every type an agent can see, looked up by name', () => {
      const problems: string[] = [];
      const coordinates = [...search.graph.visibleTypes].flatMap(name => {
        const type = schema.getType(name)!;
        if (search.graph.isRootType(name) && isObjectType(type)) {
          return Object.keys(type.getFields())
            .filter(fieldName => search.graph.isFieldVisible(name, fieldName))
            .map(fieldName => `${name}.${fieldName}`);
        }
        return [name];
      });
      for (const coordinate of coordinates) {
        for (const budget of [500, 8000]) {
          const result = search.search({ coordinates: [coordinate], budget });
          if (result.unknown.length) {
            problems.push(`${coordinate} is reported as unknown`);
          }
          problems.push(
            ...resultProblems(result, budget).map(
              problem => `${coordinate} at ${budget}: ${problem}`,
            ),
          );
        }
      }
      expect(coordinates.length).toBeGreaterThan(80);
      expect(problems.slice(0, 10)).toEqual([]);
    });

    it('keeps to the default budget of 5000 characters when none is given', () => {
      for (const intent of INTENTS) {
        const result = search.search({ intents: [intent] });
        if (result.sdl && result.coordinates.length > 1) {
          expect(result.sdl.length, intent).toBeLessThanOrEqual(5000);
        }
      }
    });

    it('adds 3000 characters to the default for each intent after the first', () => {
      const intents = ['charges missing documents', 'VAT report for a month', 'salary records'];

      expect(search.search({ intents })).toEqual(search.search({ intents, budget: 11_000 }));
      expect(search.search({ intents: intents.slice(0, 1) })).toEqual(
        search.search({ intents: intents.slice(0, 1), budget: 5000 }),
      );
    });

    it('goes over the budget for one searched match that does not fit on its own', () => {
      const result = search.search({ intents: ['wide report columns'], budget: 500 });

      expect(result.sdl!.length).toBeGreaterThan(500);
      expect(result.coordinates).toHaveLength(1);
      // What else matched exists, so it is not unknown: it is reported as left out.
      expect(result.unknown).toEqual([]);
      expect(result.omitted.length).toBeGreaterThan(0);
      // Far over: the slice is down to names and types, and says so.
      expect(result.detail).toBe('names');
    });

    it('keeps every definition that was asked for by name, whatever the budget', () => {
      const result = search.search({
        coordinates: ['Query.allCharges', 'Query.vatReport'],
        budget: 500,
      });

      expect(result.sdl!.length).toBeGreaterThan(500);
      expect(result.coordinates).toEqual(['Query.allCharges', 'Query.vatReport']);
      expect(result.omitted).toEqual([]);
    });

    it('gives each intent its best match before any gets a second one', () => {
      const intents = ['charges missing documents', 'VAT report for a month', 'salary records'];
      const each = intents.map(intent => search.search({ intents: [intent] }).coordinates[0]!);
      const together = search.search({ intents, budget: 2500 });

      expect(new Set(each).size).toBe(3);
      expect(together.coordinates.slice(0, 3)).toEqual(each);
      // The three may take the slice up to half as much again as its share of the budget.
      expect(together.sdl!.length).toBeLessThanOrEqual(2500 * 1.5);
    });

    it('says when the slice kept only the descriptions of what is sent', () => {
      const whole = search.search({ coordinates: ['Query.allCharges'], budget: 60_000 });
      // Less than the field takes with every description, and within half as much again of what
      // it takes with those of its arguments alone.
      const tight = search.search({ coordinates: ['Query.allCharges'], budget: 2500 });

      expect(whole.detail).toBeUndefined();
      expect(tight.detail).toBe('inputs');
      expect(tight.sdl).toContain('"Narrows the list down."');
    });

    it('holds a budget to between 500 and 60000 characters', () => {
      const request = {
        intents: ['charges missing documents', 'list businesses', 'salary records'],
      };

      expect(search.search({ ...request, budget: 1 })).toEqual(
        search.search({ ...request, budget: 500 }),
      );
      expect(search.search({ ...request, budget: -100 })).toEqual(
        search.search({ ...request, budget: 500 }),
      );
      expect(search.search({ ...request, budget: 10_000_000 })).toEqual(
        search.search({ ...request, budget: 60_000 }),
      );
      expect(search.search({ ...request, budget: 60_000 }).sdl!.length).toBeLessThanOrEqual(60_000);
    });
  });

  describe('catalog operations', () => {
    const MISSING_INFO = `
      """
      Charges that still miss documents
      or other information.
      """
      query ChargesMissingInfo($limit: Int = 50, $fromDate: TimelessDate) {
        allCharges(filters: { withMissingInfo: true, fromDate: $fromDate }, limit: $limit) {
          nodes {
            ...ChargeSummary
          }
        }
      }

      fragment ChargeSummary on Charge {
        id
        userDescription
        missingInfo
      }
    `;
    const RETAG = `
      "Replace the tags of one charge."
      mutation RetagCharge($chargeId: UUID!, $tags: [String!]!) {
        updateChargeTags(chargeId: $chargeId, tags: $tags) {
          id
        }
      }
    `;
    const UNDESCRIBED = `query MonthlySalaries($month: String!) { salaryRecords(month: $month) { month } }`;

    const catalog = (documents: string[], onInvalidOperation = vi.fn()) => ({
      search: createSearch({
        operations: documents.map(document => ({ document })),
        onInvalidOperation,
      }),
      onInvalidOperation,
    });

    it('shows a type through the root field an operation calls, when several lead to it', () => {
      const BY_IDS = `
        "Charges by their ids."
        query ChargesByIds($ids: [UUID!]!) { chargesByIDs(chargeIDs: $ids) { id } }
      `;
      const plain = search.search({ coordinates: ['Charge'] });
      const { search: withCatalog } = catalog([BY_IDS]);
      const preferred = withCatalog.search({ coordinates: ['Charge'] });

      // Without a catalog the first root field that returns a Charge is the way to it.
      expect(plain.sdl).toContain('charge(chargeId: UUID!): Charge');
      expect(plain.sdl).not.toContain('chargesByIDs(');
      // With one, the way is the field the reviewed operation uses, so that a type looked up
      // next to an operation comes with the field that operation calls and not with another.
      expect(preferred.sdl).toContain('chargesByIDs(chargeIDs: [UUID!]!): [Charge!]!');
      expect(preferred.sdl).not.toContain('charge(chargeId: UUID!): Charge');
    });

    it('reads the name, kind, description, variables and root fields of a document', () => {
      const { search: withCatalog, onInvalidOperation } = catalog([
        MISSING_INFO,
        RETAG,
        UNDESCRIBED,
      ]);

      expect(onInvalidOperation).not.toHaveBeenCalled();
      expect(withCatalog.operations).toEqual([
        {
          name: 'ChargesMissingInfo',
          kind: 'query',
          description: 'Charges that still miss documents or other information.',
          variables: '$limit: Int = 50, $fromDate: TimelessDate',
          rootFields: ['Query.allCharges'],
          document: MISSING_INFO.trim(),
        },
        {
          name: 'RetagCharge',
          kind: 'mutation',
          description: 'Replace the tags of one charge.',
          variables: '$chargeId: UUID!, $tags: [String!]!',
          rootFields: ['Mutation.updateChargeTags'],
          document: RETAG.trim(),
        },
        {
          name: 'MonthlySalaries',
          kind: 'query',
          description: '',
          variables: '$month: String!',
          rootFields: ['Query.salaryRecords'],
          document: UNDESCRIBED,
        },
      ]);
    });

    it('relies on graphql-js 16.15 parsing a description in front of an operation', () => {
      // The September 2025 specification allows it; older parsers reject the document. If this
      // fails after a downgrade, every described catalog operation is dropped as unparsable.
      const definition = parse('"""Described."""\nquery Q { __typename }').definitions[0];

      expect(definition).toMatchObject({ description: { value: 'Described.' } });
      expect(() => parse('"""Described."""\n{ __typename }')).toThrow(
        /descriptions are not supported/,
      );
    });

    it('returns an operation for an intent that matches it, and leads with its root field', () => {
      const { search: withCatalog } = catalog([MISSING_INFO, RETAG, UNDESCRIBED]);
      const result = withCatalog.search({ intents: ['charges that miss information'] });

      expect(result.operations.map(operation => operation.name)).toEqual(['ChargesMissingInfo']);
      expect(result.coordinates[0]).toBe('Query.allCharges');
      expect(result.sdl).toContain('allCharges(');
    });

    it('finds an operation by its name, its description and its root field', () => {
      const { search: withCatalog } = catalog([MISSING_INFO, RETAG, UNDESCRIBED]);
      const names = (intent: string) =>
        withCatalog.search({ intents: [intent] }).operations.map(operation => operation.name);

      expect(names('MonthlySalaries')).toEqual(['MonthlySalaries']);
      expect(names('replace tags')).toContain('RetagCharge');
      expect(names('salaryRecords')).toEqual(['MonthlySalaries']);
    });

    it('returns none for an intent that is about something else', () => {
      const { search: withCatalog } = catalog([MISSING_INFO, RETAG, UNDESCRIBED]);

      expect(withCatalog.search({ intents: ['business trips'] }).operations).toEqual([]);
    });

    // An operation is returned for any word it shares with the intent: here "date", from the
    // name of the variable `$fromDate`. It is still listed, but a schema field that matches more
    // of the intent leads the slice.
    it('does not let an operation that shares one word with the intent lead the slice', () => {
      const { search: withCatalog } = catalog([MISSING_INFO, RETAG, UNDESCRIBED]);
      const result = withCatalog.search({ intents: ['exchange rate for a date'] });

      expect(result.coordinates[0]).toBe('Query.exchangeRate');
    });

    it('returns an operation asked for by name, without a slice', () => {
      const { search: withCatalog } = catalog([MISSING_INFO, RETAG]);
      const result = withCatalog.search({
        coordinates: ['operation:RetagCharge', 'operation:RetagCharge', 'operation:Nope'],
      });

      expect(result.operations.map(operation => operation.name)).toEqual(['RetagCharge']);
      expect(result.unknown).toEqual(['operation:Nope']);
      expect(result.sdl).toBeNull();
      expect(result.coordinates).toEqual([]);
    });

    const CHARGE_TAGS = `
      "The tags of one charge."
      query ChargeTags($chargeId: UUID!) {
        charge(chargeId: $chargeId) {
          id
          tags {
            name
          }
        }
      }
    `;
    const ONE_CHARGE = `
      "One charge by id, with its description and amount."
      query OneCharge($chargeId: UUID!) {
        charge(chargeId: $chargeId) {
          id
          userDescription
        }
      }
    `;

    it('gives an operation after the best in full only when it matches about as well', () => {
      const { search: withCatalog } = catalog([MISSING_INFO, RETAG, CHARGE_TAGS, ONE_CHARGE]);
      const result = withCatalog.search({ intents: ['tags of one charge'] });

      expect(result.operations.map(operation => operation.name)).toEqual(['ChargeTags']);
      // The runner-up is a lookup by name away: its name, what it takes, and a sentence.
      expect(result.related).toEqual([
        {
          name: 'OneCharge',
          kind: 'query',
          variables: '$chargeId: UUID!',
          summary: 'One charge by id, with its description and amount.',
        },
      ]);
    });

    it('does not name an operation that matches far worse than the best', () => {
      const { search: withCatalog } = catalog([MISSING_INFO, RETAG, CHARGE_TAGS, ONE_CHARGE]);
      // The other three share the word "charge" with the intent, and nothing else.
      const result = withCatalog.search({ intents: ['charges that miss information'] });

      expect(result.operations.map(operation => operation.name)).toEqual(['ChargesMissingInfo']);
      expect(result.related).toEqual([]);
    });

    it('describes the root field of a leading operation in a sentence, with all it takes', () => {
      const { search: withCatalog } = catalog([MISSING_INFO, RETAG, UNDESCRIBED]);
      const result = withCatalog.search({
        intents: ['charges that miss information'],
        budget: 2500,
      });
      const filter = schema.getType('ChargeFilter') as GraphQLInputObjectType;

      // The operation next to the slice says what the field is for.
      expect(result.sdl).toContain('"All charges of the business, newest first."');
      expect(result.sdl).not.toContain('Filter by tags, dates, status or missing');
      // What a caller can send is what the slice is for.
      expect(fieldNames(result.sdl, 'ChargeFilter')).toEqual(Object.keys(filter.getFields()));
      // What comes back is in the document of the operation: here it is a name.
      expect(fieldNames(result.sdl, 'Charge')).toEqual(['id']);
    });

    it('shows what the operation returns when there is room for it', () => {
      const { search: withCatalog } = catalog([MISSING_INFO, RETAG, UNDESCRIBED]);
      const result = withCatalog.search({
        intents: ['charges that miss information'],
        budget: 20_000,
      });

      expect(fieldNames(result.sdl, 'Charge')).toContain('userDescription');
    });

    it('names what else matched the intent without showing it, apart from what is sent', () => {
      const { search: withCatalog } = catalog([MISSING_INFO, RETAG, UNDESCRIBED]);
      const led = withCatalog.search({ intents: ['charges that miss information'] });
      const unled = search.search({ intents: ['charges that miss information'], budget: 20_000 });

      // The filter field that matched narrows the call, so it stays, described in full.
      expect(led.coordinates).toEqual(['Query.allCharges', 'ChargeFilter.withMissingInfo']);
      expect(led.sdl).toContain(
        '"Only charges with missing documents, transactions or other information."',
      );
      // The rest is a lookup away, by the names given.
      expect(led.omitted).toEqual(
        expect.arrayContaining(['MissingChargeInfo', 'Charge.missingInfo']),
      );
      // With no operation to lead, the same matches are the answer.
      expect(unled.coordinates).toEqual(
        expect.arrayContaining(['MissingChargeInfo', 'Charge.missingInfo']),
      );
    });

    it('does not report as left out what the slice shows', () => {
      const { search: withCatalog } = catalog([MISSING_INFO, RETAG, UNDESCRIBED]);
      for (const intent of ['charges that miss information', 'charges by tags', 'retag']) {
        const result = withCatalog.search({ intents: [intent] });

        expect(result.omitted.filter(name => result.coordinates.includes(name))).toEqual([]);
      }
    });

    it('returns at most three operations for one intent', () => {
      const many = Array.from(
        { length: 6 },
        (_, index) =>
          `query Salaries${index}($month: String!) { salaryRecords(month: $month) { month } }`,
      );
      const { search: withCatalog } = catalog(many);

      expect(withCatalog.operations).toHaveLength(6);
      expect(withCatalog.search({ intents: ['salaries'] }).operations).toHaveLength(3);
    });

    it('names the ones after those in brief: enough to run one, without its document', () => {
      const many = Array.from(
        { length: 9 },
        (_, index) =>
          `"Salary records of one month. Variant ${index}."\nquery Salaries${index}($month: String!) { salaryRecords(month: $month) { month } }`,
      );
      const { search: withCatalog } = catalog(many);
      const result = withCatalog.search({ intents: ['salaries'] });
      const full = result.operations.map(operation => operation.name);

      expect(result.related).toHaveLength(4);
      expect(result.related.filter(operation => full.includes(operation.name))).toEqual([]);
      expect(result.related[0]).toEqual({
        name: expect.stringMatching(/^Salaries\d$/),
        kind: 'query',
        variables: '$month: String!',
        summary: 'Salary records of one month.',
      });
    });

    it('does not name in brief an operation another intent returned in full', () => {
      const { search: withCatalog } = catalog([MISSING_INFO, RETAG, UNDESCRIBED]);
      const result = withCatalog.search({ intents: ['charges missing info', 'retag a charge'] });
      const full = result.operations.map(operation => operation.name);

      expect(result.related.filter(operation => full.includes(operation.name))).toEqual([]);
    });

    it.each([
      ['does not parse', 'query Broken { allCharges { ', '(unparsable)', /Syntax Error/],
      ['is not named', '{ allBusinesses { id } }', '(unnamed)', /exactly one named operation/],
      [
        'has two operations',
        'query First { allBusinesses { id } } query Second { allBusinesses { id } }',
        'First',
        /exactly one named operation/,
      ],
      [
        'has no operation at all',
        'fragment F on Charge { id }',
        '(unnamed)',
        /exactly one named operation/,
      ],
      [
        'selects a field that does not exist',
        'query Wrong { allBusinesses { id nope } }',
        'Wrong',
        /Cannot query field "nope" on type "Business"/,
      ],
      [
        'leaves a required argument out',
        'query NoArgument { charge { id } }',
        'NoArgument',
        // `argument "chargeId"` in graphql 16, `Argument "Query.charge(chargeId:)"` in 17.
        /argument .*chargeId.* of type "UUID!" is required/i,
      ],
      [
        'uses a fragment it does not define',
        'query NoFragment { allBusinesses { ...Missing } }',
        'NoFragment',
        /Unknown fragment "Missing"/,
      ],
      [
        'runs a mutation agents may not use',
        'mutation Merge($id: UUID!) { mergeBusinesses(targetId: $id, sourceIds: []) { id } }',
        'Merge',
        /Mutation\.mergeBusinesses is not visible/,
      ],
      [
        'runs such a mutation next to one they may use',
        'mutation Both($id: UUID!) { deleteCharge(chargeId: $id) setFeatureFlag(flag: NEW_LEDGER, enabled: true) }',
        'Both',
        /Mutation\.setFeatureFlag is not visible/,
      ],
      [
        'runs such a mutation through a fragment',
        'mutation Sneaky($id: UUID!) { ...Root } fragment Root on Mutation { mergeBusinesses(targetId: $id, sourceIds: []) { id } }',
        'Sneaky',
        /Mutation\.mergeBusinesses is not visible/,
      ],
      [
        'runs such a mutation through an inline fragment',
        'mutation Inline($id: UUID!) { ... on Mutation { mergeBusinesses(targetId: $id, sourceIds: []) { id } } }',
        'Inline',
        /Mutation\.mergeBusinesses is not visible/,
      ],
    ])('drops a document that %s, and says why', (_label, document, name, reason) => {
      const { search: withCatalog, onInvalidOperation } = catalog([document, UNDESCRIBED]);

      expect(withCatalog.operations.map(operation => operation.name)).toEqual(['MonthlySalaries']);
      expect(onInvalidOperation).toHaveBeenCalledTimes(1);
      expect(onInvalidOperation.mock.calls[0]![0]).toBe(name);
      expect((onInvalidOperation.mock.calls[0]![1] as string[]).join('\n')).toMatch(reason);
    });

    it.each([
      [
        'on its type',
        `query Movements($id: UUID!) {
           charge(chargeId: $id) { transactions { id sourceDescription } }
         }`,
      ],
      [
        'through a fragment',
        `query Movements($id: UUID!) { charge(chargeId: $id) { transactions { ...Movement } } }
         fragment Movement on Transaction { id sourceDescription }`,
      ],
    ])('drops a document that selects a closed field %s, and says why', (_label, document) => {
      const onInvalidOperation = vi.fn();
      const withCatalog = createSearch({
        isVisible: agentAccess(schema, {
          closedFields: new Set(['Transaction.sourceDescription']),
        }),
        operations: [{ document }, { document: UNDESCRIBED }],
        onInvalidOperation,
      });

      expect(withCatalog.operations.map(operation => operation.name)).toEqual(['MonthlySalaries']);
      expect(onInvalidOperation.mock.calls).toEqual([
        ['Movements', ['Transaction.sourceDescription is not visible']],
      ]);
    });

    it('drops an invalid document quietly when nobody listens', () => {
      const withCatalog = createSearch({ operations: [{ document: 'query Broken {' }] });

      expect(withCatalog.operations).toEqual([]);
    });

    it('lists the root fields an operation selects through fragments', () => {
      const { search: withCatalog, onInvalidOperation } = catalog([
        `query Overview($id: UUID!) {
          ...Businesses
          ... on Query { charge(chargeId: $id) { id } }
          again: charge(chargeId: $id) { id }
        }
        fragment Businesses on Query { allBusinesses { id } }`,
      ]);

      expect(onInvalidOperation).not.toHaveBeenCalled();
      expect(withCatalog.operations[0]!.rootFields).toEqual([
        'Query.allBusinesses',
        'Query.charge',
      ]);
    });

    it('accepts an operation that asks for __typename at the root', () => {
      const { search: withCatalog, onInvalidOperation } = catalog([
        'query WithTypename { __typename allBusinesses { id } }',
      ]);

      expect(onInvalidOperation).not.toHaveBeenCalled();
      expect(withCatalog.operations[0]!.rootFields).toEqual(['Query.allBusinesses']);
    });

    it('accepts every mutation when nothing is hidden', () => {
      const onInvalidOperation = vi.fn();
      const open = new SchemaSearch(schema, {
        operations: [
          {
            document:
              'mutation Merge($id: UUID!) { mergeBusinesses(targetId: $id, sourceIds: []) { id } }',
          },
        ],
        onInvalidOperation,
      });

      expect(onInvalidOperation).not.toHaveBeenCalled();
      expect(open.operations[0]!.rootFields).toEqual(['Mutation.mergeBusinesses']);
    });
  });

  describe('notes', () => {
    const notes: Note[] = [
      {
        id: 'charge-lifecycle',
        title: 'How a charge becomes complete',
        body: 'A charge is complete once it has documents, transactions and ledger records.',
      },
      {
        id: 'vat',
        title: 'VAT reporting',
        body: 'VAT is reported monthly, from the documents of the charges of that month.',
      },
      { id: 'salaries', title: 'Salaries', body: 'Salaries are recorded per employee and month.' },
      {
        id: 'reporting',
        title: 'Reporting periods',
        body: 'VAT, salaries and ledger are reported monthly.',
      },
    ];
    const withNotes = createSearch({ notes });

    it('keeps the notes it was given', () => {
      expect(withNotes.notes).toEqual(notes);
      expect(search.notes).toEqual([]);
    });

    it('returns the one note that matches an intent best', () => {
      // "Reporting periods" matches too: a second note is background the task seldom needs.
      expect(withNotes.search({ intents: ['VAT reporting'] }).notes).toEqual([notes[1]]);
    });

    it('returns one note for each intent', () => {
      const result = withNotes.search({ intents: ['VAT reporting', 'salaries per employee'] });

      expect(result.notes).toEqual([notes[1], notes[2]]);
    });

    it('returns none for an intent that is about something else', () => {
      expect(withNotes.search({ intents: ['exchange rate for a date'] }).notes).toEqual([]);
    });

    it('returns a note once for two intents that both match it', () => {
      const result = withNotes.search({ intents: ['salaries', 'salaries per employee'] });

      expect(result.notes.filter(note => note.id === 'salaries')).toHaveLength(1);
    });

    it('returns a note without a slice when nothing in the schema matches', () => {
      const lonely = createSearch({
        notes: [{ id: 'x', title: 'Quarterly xylophone audit', body: 'Nothing in the schema.' }],
      });
      const result = lonely.search({ intents: ['xylophone'] });

      expect(result.sdl).toBeNull();
      expect(result.notes.map(note => note.id)).toEqual(['x']);
    });
  });

  // A large real schema: the one of the repository this package lives in, when its codegen has
  // written it, or the one `SCHEMA_SEARCH_TEST_SCHEMA` points at. Nothing here asserts on
  // ranking: that is the business of the schema's descriptions, and changes with them. The
  // intents below are that repository's; with another schema, only the structural tests say much.
  const realSchemaPath =
    process.env['SCHEMA_SEARCH_TEST_SCHEMA'] ||
    fileURLToPath(new URL('../../../../schema.graphql', import.meta.url));

  describe.skipIf(!existsSync(realSchemaPath))('against the real schema', () => {
    const load = () => {
      const real = buildSchema(readFileSync(realSchemaPath, 'utf8'), { assumeValid: true });
      const mutationTypeName = real.getMutationType()?.name;
      const onInvalidOperation = vi.fn();
      const realSearch = new SchemaSearch(real, {
        isVisible: ({ typeName, fieldName }) =>
          typeName !== mutationTypeName || !!agentDirectiveOfMutation(real, fieldName),
        synonyms: { invoice: ['document'], expense: ['charge'] },
        printedDirectives: ['agent'],
        onInvalidOperation,
      });
      const hiddenMutations = Object.keys(real.getMutationType()?.getFields() ?? {}).filter(
        name => !agentDirectiveOfMutation(real, name),
      );
      /** What `resultProblems` checks, plus: no hidden mutation is a field of the slice's Mutation. */
      const problemsOf = (result: SchemaSearchResult, budget: number) => {
        const problems = resultProblems(result, budget, real, []);
        const shown = result.sdl
          ? buildSchema(result.sdl).getMutationType()?.getFields()
          : undefined;
        for (const name of hiddenMutations) {
          if (shown?.[name]) {
            problems.push(`shows Mutation.${name}, which is not marked @agent`);
          }
        }
        return problems;
      };
      return { real, realSearch, problemsOf };
    };

    const REAL_INTENTS = [
      'charges missing documents',
      'VAT report for a month',
      "update a charge's tags",
      'ledger records of a charge',
      'business trip expenses',
      'salary records',
      'exchange rate for a date',
      'bank transactions by date',
      'list businesses',
      'upload an invoice',
    ];

    it('answers natural-language intents with valid slices of the schema', () => {
      const { realSearch, problemsOf } = load();
      const problems: string[] = [];
      const withoutSlice: string[] = [];
      for (const intent of REAL_INTENTS) {
        for (const budget of [2000, 8000, 30_000]) {
          const result = realSearch.search({ intents: [intent], budget });
          if (!result.sdl) {
            withoutSlice.push(intent);
          }
          problems.push(
            ...problemsOf(result, budget).map(problem => `"${intent}" at ${budget}: ${problem}`),
          );
        }
      }
      expect(withoutSlice).toEqual([]);
      expect(problems.slice(0, 10)).toEqual([]);
    }, 60_000);

    it('answers all of them at once with one valid slice', () => {
      const { realSearch, problemsOf } = load();
      const result = realSearch.search({ intents: REAL_INTENTS.slice(0, 8), budget: 60_000 });

      expect(result.sdl).not.toBeNull();
      expect(problemsOf(result, 60_000)).toEqual([]);
      expect(sliceProblems(result.sdl!)).toEqual([]);
    }, 60_000);

    it('gives a valid slice for every root field an agent can see', () => {
      const { real, realSearch, problemsOf } = load();
      const problems: string[] = [];
      const withoutQuery: string[] = [];
      const coordinates = [real.getQueryType(), real.getMutationType()].flatMap(root =>
        root
          ? Object.keys(root.getFields())
              .filter(name => realSearch.graph.isFieldVisible(root.name, name))
              .map(name => `${root.name}.${name}`)
          : [],
      );
      for (const coordinate of coordinates) {
        const result = realSearch.search({ coordinates: [coordinate] });
        if (result.unknown.length || !result.sdl) {
          problems.push(`${coordinate} gave no slice`);
          continue;
        }
        problems.push(...problemsOf(result, 8000).map(problem => `${coordinate}: ${problem}`));
        if (sliceProblems(result.sdl).includes(MISSING_QUERY_ROOT)) {
          withoutQuery.push(coordinate);
        }
      }
      expect(coordinates.length).toBeGreaterThan(100);
      expect(problems.slice(0, 10)).toEqual([]);
      // The open question of slice.test.ts, on the real schema: a slice for a mutation has no
      // query type. Only mutations are affected.
      expect(withoutQuery.filter(coordinate => !coordinate.startsWith('Mutation.'))).toEqual([]);
    }, 120_000);

    it('gives a valid slice for every interface together with each type implementing it', () => {
      // Where one definition constrains another: an implementer has to carry the fields of its
      // interface as the interface shows them, arguments included.
      const { real, realSearch, problemsOf } = load();
      const problems: string[] = [];
      let pairs = 0;
      for (const name of realSearch.graph.visibleTypes) {
        const type = real.getType(name)!;
        if (!isInterfaceType(type)) {
          continue;
        }
        const fieldsWithArguments = Object.values(type.getFields())
          .filter(field => field.args.length > 0)
          .map(field => `${name}.${field.name}`);
        for (const implementer of real.getImplementations(type).objects) {
          pairs += 1;
          for (const coordinates of [
            [name, implementer.name],
            [implementer.name, name],
            ...fieldsWithArguments.map(field => [field, implementer.name]),
            // The implementer shown for another of its fields, so not in full.
            ...fieldsWithArguments.map(field => [
              field,
              `${implementer.name}.${Object.keys(implementer.getFields()).find(other => !field.endsWith(`.${other}`))}`,
            ]),
          ]) {
            const result = realSearch.search({ coordinates, budget: 60_000 });
            problems.push(
              ...problemsOf(result, 60_000).map(
                problem => `${coordinates.join(' + ')}: ${problem}`,
              ),
            );
          }
        }
      }
      expect(pairs).toBeGreaterThan(10);
      expect(problems.slice(0, 10)).toEqual([]);
    }, 120_000);

    it('gives a valid slice for every type an agent can see', () => {
      const { real, realSearch, problemsOf } = load();
      const problems: string[] = [];
      const names = [...realSearch.graph.visibleTypes].filter(
        name =>
          !realSearch.graph.isRootType(name) &&
          !['String', 'Int', 'Float', 'Boolean', 'ID'].includes(name),
      );
      for (const name of names) {
        const result = realSearch.search({ coordinates: [name], budget: 4000 });
        if (result.unknown.length || !result.sdl) {
          problems.push(`${name} gave no slice`);
          continue;
        }
        problems.push(...problemsOf(result, 4000).map(problem => `${name}: ${problem}`));
      }
      expect(real.getType(names[0]!)).toBeDefined();
      expect(names.length).toBeGreaterThan(200);
      expect(problems.slice(0, 10)).toEqual([]);
    }, 120_000);
  });
});
