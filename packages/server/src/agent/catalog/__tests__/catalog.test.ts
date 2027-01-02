import {
  getNamedType,
  getNullableType,
  isCompositeType,
  isEnumType,
  isInputObjectType,
  isInterfaceType,
  isListType,
  isObjectType,
  isUnionType,
  Kind,
  parse,
  type GraphQLCompositeType,
  type GraphQLOutputType,
  type GraphQLSchema,
  type OperationDefinitionNode,
  type SelectionSetNode,
} from 'graphql';
import { describe, expect, it } from 'vitest';
import { agentDirectiveOfMutation, type CatalogOperation } from '@accounter/yoga-plugin-agent-api';
import { notes } from '../notes.js';
import { operations } from '../operations.js';
import { hasSchema, loadCatalogSearch, needsSchema } from './catalog-search.js';

const MAX_DESCRIPTION = 400;
const MAX_NOTE_BODY = 700;

/** Variables that page or cap a list. */
const PAGING_VARIABLES = ['first', 'after', 'limit', 'page', 'offset'];

/**
 * Queries that return a list and declare no paging variable, each with why its result is bounded
 * all the same.
 */
const BOUNDED_WITHOUT_PAGING: Record<string, string> = {
  chargeDetails: 'one entry per id asked for',
  chargesLedgerStatus: 'one entry per id asked for',
  securitiesChargeExecutions: 'one entry per id asked for',
  documentFilePages: 'at most 5 pages of one document, with nextPage',
  findChargeMatches: 'at most 5 matches',
  miscExpensesByCharge: 'the misc expenses of one charge',
  myBusinesses: "the caller's own memberships",
  vatReport: 'the documents of one business in one month',
  vatReportSummary: 'the charges of one business in one month',
  listTags: 'reference data of the businesses in scope',
  listTaxCategories: 'reference data of the businesses in scope',
  listSortCodes: 'reference data of the businesses in scope',
  listFinancialAccounts: 'reference data of the businesses in scope',
  listClients: 'reference data of the businesses in scope',
  listBusinessTrips: 'reference data of the businesses in scope',
  accountBalances: 'one row per bank account and currency',
  annualFinancialStatements: 'the rows, notes and checks of one year of one business',
  balanceReport: 'one entry per period between two dates',
  balanceReportBreakdown: 'one entry per counterparty or tag of a report the filters bound',
  securityHoldings: 'one row per security held',
  listAuthorityFiles: 'one file per account at an authority, five at most',
  authorityFileDifferences: 'the movements and details of one file at one authority',
  listAuthorityExportsDue: 'one entry per page of the catalogue, under thirty',
  listAuthorityViews: 'the fixed catalogue of pages, under thirty',
};

/**
 * Queries on a root field that offers no paging and whose result grows with the data. The schema
 * leaves no way to page them, so the description has to say so and name what to bound them with.
 */
const UNPAGED_BY_SCHEMA = [
  'searchTransactions',
  'swiftTransferDetails',
  'searchDocuments',
  'ledgerBalances',
  'ledgerStatement',
  'clientContracts',
  'balanceReportTransactions',
  'salaryRecords',
];

const operationOf = (operation: CatalogOperation): OperationDefinitionNode =>
  parse(operation.document).definitions.find(
    (definition): definition is OperationDefinitionNode =>
      definition.kind === Kind.OPERATION_DEFINITION,
  )!;

const variableNames = (operation: CatalogOperation): string[] =>
  (operationOf(operation).variableDefinitions ?? []).map(variable => variable.variable.name.value);

/** The fields a selection set selects on a type, through inline fragments, with their types. */
function selectedFields(
  schema: GraphQLSchema,
  parent: GraphQLCompositeType,
  selectionSet: SelectionSetNode,
): { name: string; type: GraphQLOutputType; selectionSet?: SelectionSetNode }[] {
  return selectionSet.selections.flatMap(selection => {
    if (selection.kind === Kind.INLINE_FRAGMENT) {
      const condition = selection.typeCondition
        ? schema.getType(selection.typeCondition.name.value)
        : parent;
      return isCompositeType(condition)
        ? selectedFields(schema, condition, selection.selectionSet)
        : [];
    }
    if (selection.kind !== Kind.FIELD || isUnionType(parent)) {
      return [];
    }
    const field = parent.getFields()[selection.name.value];
    return field
      ? [{ name: field.name, type: field.type, selectionSet: selection.selectionSet }]
      : [];
  });
}

const isList = (type: GraphQLOutputType): boolean => isListType(getNullableType(type));

/** Whether a query returns a list: as its root field, or as a field of the object it returns. */
function returnsList(schema: GraphQLSchema, operation: CatalogOperation): boolean {
  const root = schema.getQueryType()!;
  return selectedFields(schema, root, operationOf(operation).selectionSet).some(field => {
    if (isList(field.type)) {
      return true;
    }
    const returned = getNamedType(field.type);
    return (
      !!field.selectionSet &&
      isCompositeType(returned) &&
      selectedFields(schema, returned, field.selectionSet).some(
        inner => isList(inner.type) && isCompositeType(getNamedType(inner.type)),
      )
    );
  });
}

/** Root fields of an operation whose result is a union that can be a `CommonError`. */
function commonErrorResults(schema: GraphQLSchema, operation: CatalogOperation) {
  const root = operation.kind === 'mutation' ? schema.getMutationType()! : schema.getQueryType()!;
  return selectedFields(schema, root, operationOf(operation).selectionSet).filter(field => {
    const returned = getNamedType(field.type);
    return isUnionType(returned) && returned.getTypes().some(type => type.name === 'CommonError');
  });
}

/** Every name a description may refer to: schema members, directives, operations and variables. */
function knownNames(schema: GraphQLSchema, catalog: readonly CatalogOperation[]) {
  const members = new Set<string>();
  const types = new Set<string>();
  for (const type of Object.values(schema.getTypeMap())) {
    types.add(type.name);
    if (isObjectType(type) || isInterfaceType(type)) {
      for (const field of Object.values(type.getFields())) {
        members.add(field.name);
        for (const arg of field.args) {
          members.add(arg.name);
        }
      }
    } else if (isInputObjectType(type)) {
      for (const name of Object.keys(type.getFields())) {
        members.add(name);
      }
    } else if (isEnumType(type)) {
      for (const value of type.getValues()) {
        members.add(value.name);
      }
    }
  }
  for (const directive of schema.getDirectives()) {
    members.add(directive.name);
  }
  for (const operation of catalog) {
    members.add(operation.name);
    for (const variable of variableNames(operation)) {
      members.add(variable);
    }
  }
  return { members, types };
}

/** `camelCase` and `PascalCase` words of a text: the ones that can only be meant as identifiers. */
const identifiersIn = (text: string) => ({
  camel: text.match(/\b[a-z][a-z0-9]*(?:[A-Z][a-z0-9]*)+\b/g) ?? [],
  pascal: text.match(/\b[A-Z][a-z0-9]+(?:[A-Z][a-z0-9]+)+\b/g) ?? [],
});

describe('agent notes', () => {
  it('have unique ids, a title and a body of at most 700 characters', () => {
    const problems: string[] = [];
    const seen = new Set<string>();
    for (const note of notes) {
      if (seen.has(note.id)) {
        problems.push(`${note.id}: id used twice`);
      }
      seen.add(note.id);
      if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(note.id)) {
        problems.push(`${note.id}: id is not kebab-case`);
      }
      if (!note.title.trim()) {
        problems.push(`${note.id}: no title`);
      }
      if (!note.body.trim()) {
        problems.push(`${note.id}: no body`);
      }
      if (note.body.length > MAX_NOTE_BODY) {
        problems.push(`${note.id}: body is ${note.body.length} characters, over ${MAX_NOTE_BODY}`);
      }
    }
    expect(problems).toEqual([]);
    expect(notes.length).toBeGreaterThanOrEqual(10);
    expect(notes.length).toBeLessThanOrEqual(20);
  });
});

describe.skipIf(!hasSchema)(needsSchema('agent operations catalog'), () => {
  it('is accepted whole by the schema an agent sees', () => {
    const { search, invalid } = loadCatalogSearch();

    // Each entry names the operation and what the schema said about it.
    expect(invalid.map(({ name, errors }) => `${name}: ${errors.join('; ')}`)).toEqual([]);
    expect(search.operations).toHaveLength(operations.length);
  });

  it('names every operation once, verb first, in camelCase', () => {
    const names = loadCatalogSearch().search.operations.map(operation => operation.name);

    expect(names.filter((name, index) => names.indexOf(name) !== index)).toEqual([]);
    expect(names.filter(name => !/^[a-z]+(?:[A-Z][a-z0-9]*)*$/.test(name))).toEqual([]);
  });

  it('describes every operation in at most 400 characters', () => {
    const problems = loadCatalogSearch().search.operations.flatMap(operation => {
      const { length } = operation.description;
      if (!length) {
        return [`${operation.name}: no description`];
      }
      return length > MAX_DESCRIPTION
        ? [`${operation.name}: ${length} characters, over ${MAX_DESCRIPTION}`]
        : [];
    });

    expect(problems).toEqual([]);
  });

  it('pages every query that returns a list, or says why it is bounded', () => {
    const { schema, search } = loadCatalogSearch();
    const unpagedLists = search.operations
      .filter(
        operation =>
          operation.kind === 'query' &&
          returnsList(schema, operation) &&
          !variableNames(operation).some(name => PAGING_VARIABLES.includes(name)),
      )
      .map(operation => operation.name);
    const excused = [...Object.keys(BOUNDED_WITHOUT_PAGING), ...UNPAGED_BY_SCHEMA];

    expect(unpagedLists.filter(name => !excused.includes(name))).toEqual([]);
    // An excuse for an operation that is gone, pages now, or returns no list is stale.
    expect(excused.filter(name => !unpagedLists.includes(name))).toEqual([]);

    const silent = search.operations
      .filter(operation => UNPAGED_BY_SCHEMA.includes(operation.name))
      .filter(operation => !/not paginated/i.test(operation.description))
      .map(operation => operation.name);
    expect(silent).toEqual([]);
  });

  it('selects __typename and the CommonError message wherever a result can be a CommonError', () => {
    const { schema, search } = loadCatalogSearch();
    const problems: string[] = [];
    for (const operation of search.operations) {
      for (const field of commonErrorResults(schema, operation)) {
        const selections = field.selectionSet?.selections ?? [];
        const typename = selections.some(
          selection => selection.kind === Kind.FIELD && selection.name.value === '__typename',
        );
        const message = selections.some(
          selection =>
            selection.kind === Kind.INLINE_FRAGMENT &&
            selection.typeCondition?.name.value === 'CommonError' &&
            selection.selectionSet.selections.some(
              inner => inner.kind === Kind.FIELD && inner.name.value === 'message',
            ),
        );
        if (!typename || !message) {
          problems.push(`${operation.name}: ${field.name} can fail without the caller seeing it`);
        }
      }
    }

    expect(problems).toEqual([]);
  });

  it('says so when a mutation is destructive or has effects outside the database', () => {
    const { schema, search } = loadCatalogSearch();
    const problems: string[] = [];
    for (const operation of search.operations.filter(({ kind }) => kind === 'mutation')) {
      const directives = operation.rootFields.map(coordinate =>
        agentDirectiveOfMutation(schema, coordinate.split('.')[1]!),
      );
      if (directives.some(agent => agent?.destructive) && !/destructive/i.test(operation.description)) {
        problems.push(`${operation.name}: destructive, and the description does not say so`);
      }
      if (directives.some(agent => agent?.external) && !/external/i.test(operation.description)) {
        problems.push(`${operation.name}: external, and the description does not say so`);
      }
    }

    expect(problems).toEqual([]);
  });

  it('keeps selections lean and free of ids', () => {
    const { search } = loadCatalogSearch();
    const uuid = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

    // `formatted` is a display string: an agent reads `raw` and `currency`.
    expect(
      search.operations.filter(({ document }) => /\bformatted\b/.test(document)).map(op => op.name),
    ).toEqual([]);
    // Which business a request reads or writes is a header, never part of a document.
    expect(search.operations.filter(({ document }) => uuid.test(document)).map(op => op.name)).toEqual(
      [],
    );
  });

  it('refers only to names that exist, in descriptions and in notes', () => {
    const { schema, search } = loadCatalogSearch();
    const { members, types } = knownNames(schema, search.operations);
    const texts = [
      ...search.operations.map(operation => ({ from: operation.name, text: operation.description })),
      ...notes.map(note => ({ from: `note ${note.id}`, text: `${note.title} ${note.body}` })),
    ];
    const unknown = texts.flatMap(({ from, text }) => {
      const { camel, pascal } = identifiersIn(text);
      return [
        ...camel.filter(name => !members.has(name)),
        ...pascal.filter(name => !types.has(name) && !members.has(name)),
      ].map(name => `${from}: ${name}`);
    });

    expect(unknown).toEqual([]);
  });
});
