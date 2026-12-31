import {
  buildSchema,
  doTypesOverlap,
  getNamedType,
  isAbstractType,
  isCompositeType,
  isInterfaceType,
  isIntrospectionType,
  isObjectType,
  type GraphQLSchema,
} from 'graphql';
import { describe, expect, it, vi } from 'vitest';
import {
  buildSchemaGraph,
  type FieldVisibility,
  type PathStep,
  type SchemaGraph,
} from '../../src/schema-search/graph.js';
import {
  AGENT_MUTATIONS,
  agentVisibility,
  buildFixtureSchema,
  HIDDEN_MUTATIONS,
  HIDDEN_ONLY_TYPES,
  UNREACHABLE_TYPES,
} from './fixture-schema.js';

const schema = buildFixtureSchema();
const everything = buildSchemaGraph(schema);
const forAgents = buildSchemaGraph(schema, agentVisibility(schema));

const step = (typeName: string, fieldName: string): PathStep => ({ typeName, fieldName });
/** Shows everything but the fields named, as `Type.field`. */
const without =
  (...coordinates: string[]): FieldVisibility =>
  ({ typeName, fieldName }) =>
    !coordinates.includes(`${typeName}.${fieldName}`);

/**
 * Whether `path` is a real chain of fields from a root type to `target`: each step is a field of
 * the type the step before returned (or of a type that belongs to it, when that was an interface
 * or a union), and the last one returns `target` or something `target` belongs to.
 */
function pathProblem(
  from: GraphQLSchema,
  graph: SchemaGraph,
  target: string,
  path: PathStep[],
): string | null {
  // The rule a fragment spread goes by: two composite types are related when some object type
  // belongs to both. `Error` is reached where the union holding `CommonError` is returned.
  const related = (a: string, b: string) => {
    if (a === b) {
      return true;
    }
    const [typeA, typeB] = [from.getType(a), from.getType(b)];
    return (
      !!typeA &&
      !!typeB &&
      isCompositeType(typeA) &&
      isCompositeType(typeB) &&
      doTypesOverlap(from, typeA, typeB)
    );
  };
  if (!path.length) {
    return graph.isRootType(target) ? null : `${target} has an empty path but is not a root type`;
  }
  if (!graph.isRootType(path[0]!.typeName)) {
    return `the path to ${target} starts at ${path[0]!.typeName}, which is not a root type`;
  }
  let reached: string | null = null;
  for (const { typeName, fieldName } of path) {
    const type = from.getType(typeName);
    if (!type || !(isObjectType(type) || isInterfaceType(type))) {
      return `${typeName} has no fields`;
    }
    const field = type.getFields()[fieldName];
    if (!field) {
      return `${typeName}.${fieldName} does not exist`;
    }
    if (!graph.isFieldVisible(typeName, fieldName)) {
      return `${typeName}.${fieldName} is hidden`;
    }
    if (reached !== null && !related(reached, typeName)) {
      return `${typeName}.${fieldName} does not follow from ${reached}`;
    }
    reached = getNamedType(field.type).name;
  }
  return related(reached!, target) ? null : `the path ends at ${reached}, not at ${target}`;
}

describe('buildSchemaGraph', () => {
  describe('root types', () => {
    it('lists Query before Mutation', () => {
      expect(everything.rootTypeNames).toEqual(['Query', 'Mutation']);
      expect(everything.isRootType('Query')).toBe(true);
      expect(everything.isRootType('Mutation')).toBe(true);
      expect(everything.isRootType('Charge')).toBe(false);
      expect(everything.isRootType('Nope')).toBe(false);
    });

    it('goes by the root types the schema names, not by the names Query and Mutation', () => {
      const renamed = buildSchemaGraph(
        buildSchema(`
          schema { query: Root mutation: Writes }
          type Root { thing: Thing }
          type Writes { change(input: ChangeInput!): Thing }
          type Thing { id: ID! }
          input ChangeInput { name: String }
          type Query { notARoot: Int }
        `),
      );

      expect(renamed.rootTypeNames).toEqual(['Root', 'Writes']);
      expect(renamed.isRootType('Query')).toBe(false);
      expect(renamed.pathTo.get('Thing')).toEqual([step('Root', 'thing')]);
      expect(renamed.visibleTypes.has('Query')).toBe(false);
    });

    it('works without a mutation type, and leaves subscriptions out', () => {
      const graph = buildSchemaGraph(
        buildSchema(`
          type Query { a: A }
          type A { id: ID! }
          type Subscription { ticks: Tick }
          type Tick { at: String }
        `),
      );

      expect(graph.rootTypeNames).toEqual(['Query']);
      expect(graph.visibleTypes.has('A')).toBe(true);
      expect(graph.visibleTypes.has('Tick')).toBe(false);
      expect(graph.visibleTypes.has('Subscription')).toBe(false);
    });
  });

  describe('visibility of fields', () => {
    it('asks the predicate about the fields of every type it comes to, and of no input type', () => {
      const isVisible = vi.fn<FieldVisibility>(() => true);
      const graph = buildSchemaGraph(schema, isVisible);

      const asked = new Set(isVisible.mock.calls.map(([coordinate]) => coordinate.typeName));
      const withFields = [...graph.visibleTypes].filter(name => {
        const type = schema.getType(name);
        return isObjectType(type) || isInterfaceType(type);
      });
      expect([...asked].sort()).toEqual(withFields.sort());
    });

    it('hides what the predicate rejects, at the root and below it', () => {
      for (const name of HIDDEN_MUTATIONS) {
        expect(forAgents.isFieldVisible('Mutation', name)).toBe(false);
        expect(everything.isFieldVisible('Mutation', name)).toBe(true);
      }
      for (const name of AGENT_MUTATIONS) {
        expect(forAgents.isFieldVisible('Mutation', name)).toBe(true);
      }
      expect(forAgents.isFieldVisible('Query', 'allCharges')).toBe(true);

      const nothing = buildSchemaGraph(schema, () => false);
      expect(nothing.isFieldVisible('Query', 'allCharges')).toBe(false);

      const someTags = buildSchemaGraph(schema, without('Charge.tags'));
      expect(someTags.isFieldVisible('Charge', 'tags')).toBe(false);
      expect(someTags.isFieldVisible('Charge', 'status')).toBe(true);
    });

    it('never shows introspection fields', () => {
      expect(everything.isFieldVisible('Query', '__typename')).toBe(false);
      expect(everything.isFieldVisible('Query', '__schema')).toBe(false);
      expect(everything.isFieldVisible('Charge', '__typename')).toBe(false);
    });
  });

  describe('visible types', () => {
    it('has every type a visible field returns, at any depth', () => {
      for (const name of ['Charge', 'Money', 'Tag', 'Transaction', 'FinancialAccount', 'Ledger']) {
        expect(forAgents.visibleTypes.has(name), name).toBe(true);
      }
      expect(forAgents.visibleTypes.has('LedgerBalance')).toBe(true);
      expect(forAgents.visibleTypes.has('PageInfo')).toBe(true);
    });

    it('has the root types themselves', () => {
      expect(forAgents.visibleTypes.has('Query')).toBe(true);
      expect(forAgents.visibleTypes.has('Mutation')).toBe(true);
    });

    it('has what arguments take: input types, the inputs nested in them, enums, scalars', () => {
      for (const name of [
        'ChargeFilter',
        'ChargeSortInput',
        'ChargeSortField',
        'AmountRangeInput',
        'MoneyInput',
        'RoundingInput',
        'RoundingMode',
        'PrecisionInput',
        'PrecisionUnit',
        'ChargeRef',
        'WideReportOptions',
        'FileFormat',
        'ValidationRule',
        'UUID',
        'TimelessDate',
      ]) {
        expect(forAgents.visibleTypes.has(name), name).toBe(true);
      }
    });

    it('has the members of a union and the implementers of an interface', () => {
      for (const name of [
        'SearchResult',
        'Business',
        'Invoice',
        'Document',
        'Receipt',
        'FinancialEntity',
        'TaxCategory',
        'BusinessTripExpense',
        'BusinessTripFlightExpense',
        'BusinessTripAccommodationExpense',
      ]) {
        expect(forAgents.visibleTypes.has(name), name).toBe(true);
      }
    });

    it('has an interface that is only reached through a type implementing it', () => {
      // No field returns `Error`: it is reached from CommonError, a member of result unions.
      expect(forAgents.visibleTypes.has('CommonError')).toBe(true);
      expect(forAgents.visibleTypes.has('Error')).toBe(true);
    });

    it('has the built-in scalars that are used, and no introspection type', () => {
      for (const name of ['String', 'Int', 'Float', 'Boolean']) {
        expect(forAgents.visibleTypes.has(name), name).toBe(true);
      }
      for (const name of forAgents.visibleTypes) {
        expect(isIntrospectionType(schema.getType(name)!), name).toBe(false);
      }
    });

    it('leaves out the types only hidden mutations reach', () => {
      for (const name of HIDDEN_ONLY_TYPES) {
        expect(forAgents.visibleTypes.has(name), name).toBe(false);
        expect(forAgents.pathTo.has(name), name).toBe(false);
        expect(forAgents.usage.has(name), name).toBe(false);
        expect(everything.visibleTypes.has(name), name).toBe(true);
      }
    });

    it('leaves out the types only a hidden field below the roots reaches', () => {
      const graph = buildSchemaGraph(schema, without('Charge.ledger', 'Charge.validation'));

      for (const name of ['Ledger', 'LedgerBalance', 'ChargeValidation', 'ValidationRule']) {
        expect(everything.visibleTypes.has(name), name).toBe(true);
        expect(graph.visibleTypes.has(name), name).toBe(false);
        expect(graph.usage.has(name), name).toBe(false);
      }
      // Ledger.records returns it too, but so does Query.ledgerRecords.
      expect(graph.visibleTypes.has('LedgerRecord')).toBe(true);
    });

    it('keeps a type a hidden mutation returns when a visible field returns it too', () => {
      // mergeBusinesses is hidden and returns Business; allBusinesses is not.
      expect(forAgents.visibleTypes.has('Business')).toBe(true);
    });

    it('leaves out a type no field takes or returns', () => {
      for (const name of UNREACHABLE_TYPES) {
        expect(everything.visibleTypes.has(name), name).toBe(false);
      }
    });

    it('is exactly the types in the schema minus the hidden and unreachable ones', () => {
      const all = Object.values(schema.getTypeMap())
        .filter(type => !isIntrospectionType(type))
        .map(type => type.name);
      const expected = all.filter(
        name =>
          !(HIDDEN_ONLY_TYPES as readonly string[]).includes(name) &&
          !(UNREACHABLE_TYPES as readonly string[]).includes(name) &&
          // `ID` is built in, and nothing in the fixture uses it.
          name !== 'ID',
      );

      expect([...forAgents.visibleTypes].sort()).toEqual(expected.sort());
    });

    it('sees nothing but the roots when every root field is hidden', () => {
      const nothing = buildSchemaGraph(schema, () => false);

      expect([...nothing.visibleTypes].sort()).toEqual(['Mutation', 'Query']);
      expect(nothing.usage.size).toBe(0);
    });
  });

  describe('paths', () => {
    it('gives the root types an empty path', () => {
      expect(forAgents.pathTo.get('Query')).toEqual([]);
      expect(forAgents.pathTo.get('Mutation')).toEqual([]);
    });

    it('gives a type a root field returns that one field', () => {
      expect(forAgents.pathTo.get('Charge')).toEqual([step('Query', 'charge')]);
      expect(forAgents.pathTo.get('PaginatedCharges')).toEqual([step('Query', 'allCharges')]);
      expect(forAgents.pathTo.get('VatReport')).toEqual([step('Query', 'vatReport')]);
    });

    it('gives a deeper type a shortest chain of fields', () => {
      expect(forAgents.pathTo.get('Money')).toEqual([
        step('Query', 'charge'),
        step('Charge', 'totalAmount'),
      ]);
      expect(forAgents.pathTo.get('LedgerBalance')).toEqual([
        step('Query', 'charge'),
        step('Charge', 'ledger'),
        step('Ledger', 'balance'),
      ]);
      // Not charge → transactions → Transaction: transactionsByDate returns it directly.
      expect(forAgents.pathTo.get('Transaction')).toEqual([step('Query', 'transactionsByDate')]);
      expect(forAgents.pathTo.get('FinancialAccount')).toEqual([
        step('Query', 'transactionsByDate'),
        step('Transaction', 'account'),
      ]);
    });

    it('prefers a path through Query to one through Mutation', () => {
      // updateChargeTags returns Charge as well.
      expect(forAgents.pathTo.get('Charge')![0]!.typeName).toBe('Query');
      const throughMutation = [...forAgents.pathTo]
        .filter(
          ([name, path]) =>
            path[0]?.typeName === 'Mutation' && isCompositeType(schema.getType(name)),
        )
        .map(([name]) => name);
      // Only what no query returns.
      expect(throughMutation.sort()).toEqual([
        'CommonError',
        'Error',
        'UpdateChargeResult',
        'UploadDocumentResult',
      ]);
    });

    it('reaches a concrete type where its interface or union is reached: fields only', () => {
      expect(forAgents.pathTo.get('Document')).toEqual([step('Query', 'document')]);
      expect(forAgents.pathTo.get('Invoice')).toEqual([step('Query', 'document')]);
      expect(forAgents.pathTo.get('Receipt')).toEqual([step('Query', 'document')]);
      expect(forAgents.pathTo.get('SearchResult')).toEqual([step('Query', 'search')]);
      expect(forAgents.pathTo.get('BusinessTripFlightExpense')).toEqual([
        step('Query', 'allBusinessTrips'),
        step('BusinessTrip', 'expenses'),
      ]);
    });

    it('reaches an interface where a type implementing it is reached', () => {
      expect(forAgents.pathTo.get('CommonError')).toEqual([step('Mutation', 'updateCharge')]);
      expect(forAgents.pathTo.get('Error')).toEqual([step('Mutation', 'updateCharge')]);
    });

    it('goes round a hidden field to a type that another field returns', () => {
      const graph = buildSchemaGraph(schema, without('Charge.totalAmount'));

      expect(forAgents.pathTo.get('Money')).toContainEqual(step('Charge', 'totalAmount'));
      expect(pathProblem(schema, graph, 'Money', graph.pathTo.get('Money')!)).toBeNull();
    });

    it('never goes through a hidden root field', () => {
      for (const path of forAgents.pathTo.values()) {
        for (const { typeName, fieldName } of path) {
          expect(forAgents.isFieldVisible(typeName, fieldName)).toBe(true);
        }
      }
      // With everything visible ApiKey is one field away; hidden, it has no path at all.
      expect(everything.pathTo.get('ApiKey')).toEqual([step('Mutation', 'rotateApiKey')]);
      expect(forAgents.pathTo.has('ApiKey')).toBe(false);
    });

    it.each([
      ['everything visible', everything],
      ['agent visibility', forAgents],
    ])('gives every type a real chain of fields from a root (%s)', (_label, graph) => {
      const problems: string[] = [];
      for (const [target, path] of graph.pathTo) {
        const problem = pathProblem(schema, graph, target, path);
        if (problem) {
          problems.push(problem);
        }
      }
      expect(problems).toEqual([]);
    });

    it.each([
      ['everything visible', everything],
      ['agent visibility', forAgents],
    ])('has no path longer than the path to its last step plus one (%s)', (_label, graph) => {
      for (const [target, path] of graph.pathTo) {
        const last = path.at(-1);
        if (last) {
          expect(graph.pathTo.get(last.typeName)!.length, target).toBeLessThanOrEqual(
            path.length - 1,
          );
        }
      }
    });

    it('has a path for every visible type that can be selected', () => {
      for (const name of forAgents.visibleTypes) {
        const type = schema.getType(name)!;
        if (isObjectType(type) || isInterfaceType(type) || isAbstractType(type)) {
          expect(forAgents.pathTo.has(name), name).toBe(true);
        }
      }
    });
  });

  describe('usage', () => {
    it('says which argument takes an input type', () => {
      expect(forAgents.usage.get('ChargeFilter')).toEqual({
        kind: 'argument',
        typeName: 'Query',
        fieldName: 'allCharges',
      });
      expect(forAgents.usage.get('UpdateChargeInput')).toEqual({
        kind: 'argument',
        typeName: 'Mutation',
        fieldName: 'updateCharge',
      });
    });

    it('says which input type a nested input type or enum is a field of', () => {
      expect(forAgents.usage.get('ChargeSortInput')).toEqual({
        kind: 'inputField',
        inputTypeName: 'ChargeFilter',
      });
      expect(forAgents.usage.get('MoneyInput')).toEqual({
        kind: 'inputField',
        inputTypeName: 'AmountRangeInput',
      });
      expect(forAgents.usage.get('PrecisionUnit')).toEqual({
        kind: 'inputField',
        inputTypeName: 'PrecisionInput',
      });
    });

    it('says which field returns an enum that is only returned', () => {
      expect(forAgents.usage.get('TransactionDirection')).toEqual({
        kind: 'output',
        typeName: 'Transaction',
        fieldName: 'direction',
      });
      expect(forAgents.usage.get('MissingChargeInfo')).toEqual({
        kind: 'output',
        typeName: 'Charge',
        fieldName: 'missingInfo',
      });
    });

    it('records an argument of a field below the roots', () => {
      expect(forAgents.usage.get('ValidationRule')).toEqual({
        kind: 'argument',
        typeName: 'Charge',
        fieldName: 'validation',
      });
      expect(forAgents.usage.get('FileFormat')).toEqual({
        kind: 'argument',
        typeName: 'Document',
        fieldName: 'file',
      });
    });

    it('keeps the first use: a root argument before anything deeper', () => {
      // UUID is the argument of the very first query field, and is used all over after that.
      expect(forAgents.usage.get('UUID')).toEqual({
        kind: 'argument',
        typeName: 'Query',
        fieldName: 'charge',
      });
      // ChargeStatus is returned by Charge.status too, which is found later than the filter.
      expect(forAgents.usage.get('ChargeStatus')).toEqual({
        kind: 'inputField',
        inputTypeName: 'ChargeFilter',
      });
    });

    it('has a use for every visible input type, enum and scalar, and only through visible fields', () => {
      for (const name of forAgents.visibleTypes) {
        const type = schema.getType(name)!;
        if (isObjectType(type) || isAbstractType(type)) {
          continue;
        }
        const usage = forAgents.usage.get(name);
        expect(usage, name).toBeDefined();
        if (usage && usage.kind !== 'inputField') {
          expect(forAgents.isFieldVisible(usage.typeName, usage.fieldName)).toBe(true);
          expect(forAgents.visibleTypes.has(usage.typeName)).toBe(true);
        }
        if (usage?.kind === 'inputField') {
          expect(forAgents.visibleTypes.has(usage.inputTypeName)).toBe(true);
        }
      }
    });

    it("takes the use of a hidden mutation's input only when the mutation is visible", () => {
      expect(everything.usage.get('RotateApiKeyInput')).toEqual({
        kind: 'argument',
        typeName: 'Mutation',
        fieldName: 'rotateApiKey',
      });
      expect(forAgents.usage.has('RotateApiKeyInput')).toBe(false);
    });
  });

  describe('preferred root fields', () => {
    const twoWays = buildSchema(`
      type Query {
        allCharges(filters: ChargeFilter): [Charge!]!
        charges(filters: ChargeFilter): [Charge!]!
      }
      type Mutation {
        touchCharge(filters: ChargeFilter): Charge
      }
      type Charge { id: ID! }
      input ChargeFilter { text: String }
    `);

    it('reaches a type through the first root field that leads to it, when none is preferred', () => {
      const graph = buildSchemaGraph(twoWays);

      expect(graph.pathTo.get('Charge')).toEqual([step('Query', 'allCharges')]);
      expect(graph.usage.get('ChargeFilter')).toEqual({
        kind: 'argument',
        typeName: 'Query',
        fieldName: 'allCharges',
      });
    });

    it('reaches it through a preferred root field instead, for the path and for the use', () => {
      const graph = buildSchemaGraph(twoWays, () => true, new Set(['Query.charges']));

      expect(graph.pathTo.get('Charge')).toEqual([step('Query', 'charges')]);
      expect(graph.usage.get('ChargeFilter')).toEqual({
        kind: 'argument',
        typeName: 'Query',
        fieldName: 'charges',
      });
    });

    it('still prefers a query to a mutation: the preference orders fields within a root type', () => {
      const graph = buildSchemaGraph(twoWays, () => true, new Set(['Mutation.touchCharge']));

      expect(graph.pathTo.get('Charge')).toEqual([step('Query', 'allCharges')]);
    });

    it('ignores a preference for a field that is hidden or does not exist', () => {
      const graph = buildSchemaGraph(
        twoWays,
        ({ fieldName }) => fieldName !== 'charges',
        new Set(['Query.charges', 'Query.nope']),
      );

      expect(graph.pathTo.get('Charge')).toEqual([step('Query', 'allCharges')]);
      expect(graph.visibleTypes).toEqual(buildSchemaGraph(twoWays).visibleTypes);
    });
  });

  it('terminates on types that refer to themselves and to each other', () => {
    const graph = buildSchemaGraph(
      buildSchema(`
        type Query { a(filter: F): A }
        type A { b: B self: A }
        type B { a: A u: U }
        union U = A | B
        input F { and: [F!] not: F g: G }
        input G { f: F }
      `),
    );

    expect([...graph.visibleTypes].sort()).toEqual(['A', 'B', 'F', 'G', 'Query', 'U']);
    expect(graph.pathTo.get('U')).toEqual([step('Query', 'a'), step('A', 'b'), step('B', 'u')]);
    expect(graph.usage.get('G')).toEqual({ kind: 'inputField', inputTypeName: 'F' });
  });

  it('gives the same graph every time', () => {
    const again = buildSchemaGraph(schema, agentVisibility(schema));

    expect([...again.visibleTypes]).toEqual([...forAgents.visibleTypes]);
    expect([...again.pathTo]).toEqual([...forAgents.pathTo]);
    expect([...again.usage]).toEqual([...forAgents.usage]);
  });
});
