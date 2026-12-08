import {
  getNamedType,
  isEnumType,
  isInputObjectType,
  isInterfaceType,
  isIntrospectionType,
  isObjectType,
  isScalarType,
  isSpecifiedScalarType,
  isUnionType,
  Kind,
  parse,
  print,
  validate,
  type DocumentNode,
  type GraphQLNamedType,
  type GraphQLSchema,
  type OperationDefinitionNode,
  type SelectionSetNode,
} from 'graphql';
import { Bm25Index, queryTerms, type FieldConfig } from './bm25.js';
import { buildSchemaGraph, type FieldVisibility, type SchemaGraph } from './graph.js';
import { buildSlice, type SliceHit } from './slice.js';
import { splitIdentifier, stem } from './tokenize.js';

/** A named, described example operation: something agents can run as it is or adapt. */
export interface OperationSource {
  /** The GraphQL document: one operation (with its description) and any fragments it uses. */
  document: string;
}

export interface CatalogOperation {
  name: string;
  kind: 'query' | 'mutation';
  description: string;
  /** Variable definitions as written, e.g. `$filters: ChargeFilter, $limit: Int = 50`. */
  variables: string;
  /** Root fields the operation selects, as coordinates (`Query.allCharges`). */
  rootFields: string[];
  document: string;
}

/** A short piece of domain knowledge that no single schema element owns. */
export interface Note {
  id: string;
  title: string;
  body: string;
}

export interface SchemaSearchOptions {
  /** Hides root fields (and with them every type only they reach). */
  isVisible?: FieldVisibility;
  /** Words a caller may use for a schema word, e.g. `invoice → document`. Keys and values are plain words. */
  synonyms?: Record<string, readonly string[]>;
  operations?: readonly OperationSource[];
  notes?: readonly Note[];
  /** Applied directives that slices print, besides `@deprecated`. */
  printedDirectives?: readonly string[];
  /** Called for an operation that does not validate against the schema; it is left out. */
  onInvalidOperation?: (name: string, errors: readonly string[]) => void;
}

export interface SchemaSearchRequest {
  /** What the caller wants to do, one capability per entry, in natural language. */
  intents?: readonly string[];
  /** Exact lookups: `Type`, `Type.field`, `Enum.VALUE`, or `operation:<name>`. */
  coordinates?: readonly string[];
  /**
   * Upper bound for the answer, in characters: the slice gets what the operations and notes
   * leave, and never less than a floor.
   */
  budget?: number;
}

/** A catalog operation that matched less well: enough to run it by name, without its document. */
export interface RelatedOperation {
  name: string;
  kind: 'query' | 'mutation';
  variables: string;
  /** The first sentence of its description. */
  summary: string;
}

export interface SchemaSearchResult {
  /** A schema document covering the matches, or null when nothing in the schema matched. */
  sdl: string | null;
  /** Coordinates the slice was built for, best first. */
  coordinates: string[];
  operations: CatalogOperation[];
  /** Operations that matched after the ones in `operations`, in brief. */
  related: RelatedOperation[];
  notes: Note[];
  /** Requested coordinates that do not exist (or are hidden). */
  unknown: string[];
  /** Matches that did not fit the budget, best first: ask for them by coordinate, or raise it. */
  omitted: string[];
  /**
   * How much the slice says, when it had to say less than everything to fit: `inputs` keeps the
   * descriptions of arguments and input fields only, `names` keeps none. Absent for a full slice.
   */
  detail?: 'inputs' | 'names';
}

type SchemaDoc =
  | { kind: 'field'; typeName: string; fieldName: string }
  | { kind: 'inputField'; typeName: string; fieldName: string }
  | { kind: 'enumValue'; typeName: string; valueName: string }
  | { kind: 'type'; typeName: string };

const SCHEMA_FIELDS: Record<string, FieldConfig> = {
  name: { weight: 3, b: 0.3 },
  description: { weight: 1.5, b: 0.75 },
  context: { weight: 0.6, b: 0.5 },
};
const TEXT_FIELDS: Record<string, FieldConfig> = {
  title: { weight: 3, b: 0.3, bonus: 0.5 },
  body: { weight: 1.5, b: 0.75 },
  context: { weight: 0.8, b: 0.5 },
};

/**
 * What an answer to one intent comes to when it holds what serves it and no more: the operation,
 * a note, and the slice with what the operation's variables take. A larger default is filled all
 * the same, with matches further down and types further out, and every search then costs that.
 */
const DEFAULT_BUDGET = 5000;
/** What each intent after the first adds to the default: three needs take more room than one. */
const BUDGET_PER_EXTRA_INTENT = 3000;
const MAX_BUDGET = 60_000;
/** What the slice gets at the least, however much the operations and notes of the answer take. */
const MIN_SLICE_BUDGET = 2500;
/**
 * The share of the budget that operations and notes may take beyond the best one of each intent.
 * The rest is for the schema: an operation is run as it is, the schema is what it is adapted from.
 */
const TEXT_SHARE = 0.4;
/** Room for a second operation when the best two of an intent are too close to tell apart. */
const MIN_TEXT_BUDGET = 3000;
/** A match scoring under this share of an intent's best match is noise. */
const RELATIVE_CUTOFF = 0.4;
/**
 * The same for catalog operations. Lower: there are few of them, a second one costs a few lines,
 * and the one that fits is often the second or third by wording.
 */
const OPERATION_CUTOFF = 0.3;
const SCHEMA_HITS_PER_INTENT = 6;
const OPERATIONS_PER_INTENT = 3;
/**
 * An operation after the best one of an intent is given in full only when it scores this close to
 * it: then the wording does not tell the two apart, and the caller has to. Anything further off
 * is named in a line, which is enough to run it by name.
 */
const CLOSE_OPERATION_SHARE = 0.75;
/** Further operations named in brief: the right one is sometimes fourth by wording. */
const RELATED_PER_INTENT = 4;
/** An operation scoring under this share of an intent's best is not worth a line. */
const RELATED_CUTOFF = 0.5;
/** One note an intent: a note is background, and the second by wording is seldom about the task. */
const NOTES_PER_INTENT = 1;
const MAX_REPORTED_OMITTED = 12;

/**
 * Verbs that open a request to change something, in the form an instruction uses ("update a
 * charge", "how do I delete a document"). These are the general ones; the verbs the schema's own
 * mutations start with (`rotateApiKey`, `issueDocument`) are added to them.
 */
const COMMON_WRITE_VERBS =
  'update change edit modify set fix correct delete remove merge create add insert upload ' +
  'attach approve unapprove mark move assign rename regenerate rebuild reclassify replace clear ' +
  'write turn make convert record register categorize categorise tag link split';
/**
 * How much a mutation gains for an intent that asks for a change, and how much the other kind of
 * root field loses: a mutation for an intent that reads, a query for one that changes.
 */
const WRITE_INTENT_BOOST = 1.5;
const READ_INTENT_PENALTY = 0.5;
/** Matches ranked before the kind of the intent is applied: the prior reorders, it does not find. */
const RERANK_POOL = 4;

/**
 * Whether an intent asks to change data: its first meaningful word is a verb of change. A plural
 * ("changes since last month") is a noun.
 */
function isWriteIntent(intent: string, verbs: ReadonlySet<string>): boolean {
  if (/\bmutations?\b/i.test(intent)) {
    return true;
  }
  const first = intent
    .toLowerCase()
    .split(/[^a-z]+/)
    .find(word => word && !LEADING_WORDS.has(word));
  return !!first && !first.endsWith('s') && verbs.has(stem(first));
}

/** Words an instruction opens with before it gets to its verb. */
const LEADING_WORDS = new Set(
  'how do does can could i we you to the a an please want need would like should let me us'.split(
    ' ',
  ),
);

/**
 * Search over a GraphQL schema for agents: natural-language intents in, a small valid schema
 * document out, together with any ready-made operations and domain notes that match.
 *
 * It follows the GraphQL AI working group's schema search proposal for what a slice is. Ranking is
 * lexical (BM25F over names, descriptions and context), so it is deterministic and needs no model
 * or service; the quality of the schema's descriptions is what decides recall.
 */
export class SchemaSearch {
  readonly graph: SchemaGraph;
  readonly operations: readonly CatalogOperation[];
  readonly notes: readonly Note[];
  private readonly schemaIndex: Bm25Index<SchemaDoc>;
  private readonly operationIndex: Bm25Index<CatalogOperation>;
  private readonly noteIndex: Bm25Index<Note>;
  private readonly synonyms: Map<string, readonly string[]>;
  private readonly printedDirectives: ReadonlySet<string>;
  /** Stems of the verbs that mark an intent as asking for a change. */
  private readonly writeVerbs: ReadonlySet<string>;

  constructor(
    private readonly schema: GraphQLSchema,
    options: SchemaSearchOptions = {},
  ) {
    this.graph = buildSchemaGraph(
      schema,
      options.isVisible,
      rootFieldsCalledBy(schema, options.operations ?? []),
    );
    this.synonyms = new Map(
      Object.entries(options.synonyms ?? {}).map(([word, alternatives]) => [
        queryTerms(word).keys().next().value ?? word,
        alternatives,
      ]),
    );
    this.printedDirectives = new Set(options.printedDirectives ?? []);
    const mutationType = schema.getMutationType();
    const mutationVerbs = Object.keys(mutationType?.getFields() ?? {})
      .filter(name => this.graph.isFieldVisible(mutationType!.name, name))
      .map(name => splitIdentifier(name)[0]?.toLowerCase() ?? '');
    this.writeVerbs = new Set(
      [...COMMON_WRITE_VERBS.split(' '), ...mutationVerbs].filter(Boolean).map(stem),
    );
    this.schemaIndex = new Bm25Index(SCHEMA_FIELDS, this.schemaDocuments());

    this.operations = (options.operations ?? []).flatMap(source => {
      const operation = this.readOperation(source, options.onInvalidOperation);
      return operation ? [operation] : [];
    });
    this.operationIndex = new Bm25Index(
      TEXT_FIELDS,
      this.operations.map(operation => ({
        fields: {
          title: operation.name,
          body: operation.description,
          context: `${operation.rootFields.join(' ')} ${operation.variables}`,
        },
        meta: operation,
      })),
    );

    this.notes = options.notes ?? [];
    this.noteIndex = new Bm25Index(
      TEXT_FIELDS,
      this.notes.map(note => ({ fields: { title: note.title, body: note.body }, meta: note })),
    );
  }

  search(request: SchemaSearchRequest): SchemaSearchResult {
    const asked = (request.intents ?? []).filter(intent => intent.trim()).length;
    const budget = Math.min(
      Math.max(
        request.budget ?? DEFAULT_BUDGET + BUDGET_PER_EXTRA_INTENT * Math.max(asked - 1, 0),
        500,
      ),
      MAX_BUDGET,
    );
    // What operations and notes may take before the slice is down to its floor. The best
    // operation and note of each intent are always given; the next ones only while they fit.
    const textBudget = Math.max(Math.floor(budget * TEXT_SHARE), MIN_TEXT_BUDGET);
    let taken = 0;
    // What each takes in the answer, with the few characters of framing a client adds.
    const sizeOf = (operation: CatalogOperation) =>
      operation.name.length +
      operation.description.length +
      operation.variables.length +
      operation.document.length +
      30;
    const noteSizeOf = (note: Note) => note.title.length + note.body.length + 10;
    const briefSizeOf = (brief: RelatedOperation) =>
      brief.name.length + brief.variables.length + brief.summary.length + 20;
    const hits: SliceHit[] = [];
    const operations: CatalogOperation[] = [];
    const related: CatalogOperation[] = [];
    const notes: Note[] = [];
    const unknown: string[] = [];
    const seen = new Set<string>();
    const addHit = (hit: SliceHit) => {
      const key = coordinateOf(hit);
      if (!seen.has(key)) {
        seen.add(key);
        hits.push(hit);
      }
    };

    // Exact lookups first: the caller named them, so they outrank anything searched for.
    for (const coordinate of request.coordinates ?? []) {
      if (coordinate.startsWith('operation:')) {
        const operation = this.operations.find(op => op.name === coordinate.slice(10));
        if (operation) {
          pushUnique(operations, operation);
        } else {
          unknown.push(coordinate);
        }
        continue;
      }
      const hit = this.resolveCoordinate(coordinate);
      if (hit) {
        addHit(hit);
      } else {
        unknown.push(coordinate);
      }
    }
    const exactHits = hits.length;
    taken += operations.reduce((sum, operation) => sum + sizeOf(operation), 0);

    const perIntent = (request.intents ?? [])
      .map(intent => intent.trim())
      .filter(Boolean)
      .map(intent => {
        const terms = queryTerms(intent, this.synonyms);
        // An intent that asks for a change is looking for a mutation, and one that does not is
        // not: "ledger balance of a business" should not be answered with a way to add a record.
        const writes = isWriteIntent(intent, this.writeVerbs);
        const mutationFactor = writes ? WRITE_INTENT_BOOST : READ_INTENT_PENALTY;
        const operationLimit = OPERATIONS_PER_INTENT + RELATED_PER_INTENT;
        const matched = cut(
          rerank(this.operationIndex.search(terms, operationLimit * RERANK_POOL), hit =>
            hit.meta.kind === 'mutation' ? mutationFactor : 1,
          ).slice(0, operationLimit),
          OPERATION_CUTOFF,
        );
        const schemaHits = rerank(
          this.schemaIndex.search(terms, SCHEMA_HITS_PER_INTENT * RERANK_POOL),
          hit =>
            this.isMutationField(hit.meta)
              ? mutationFactor
              : writes && this.isQueryField(hit.meta)
                ? READ_INTENT_PENALTY
                : 1,
        ).slice(0, SCHEMA_HITS_PER_INTENT);
        const best = matched[0]?.score ?? 0;
        const inFull = matched.filter(
          (hit, index) =>
            index === 0 ||
            (index < OPERATIONS_PER_INTENT && hit.score >= best * CLOSE_OPERATION_SHARE),
        );
        return {
          schema: cut(schemaHits),
          operations: inFull,
          related: matched.slice(inFull.length).filter(hit => hit.score >= best * RELATED_CUTOFF),
          notes: cut(this.noteIndex.search(terms, NOTES_PER_INTENT)),
        };
      });

    // Round-robin across intents, so each one gets its best match in before any gets its second.
    // What each intent brings to the slice is collected first, in order, so that the best match
    // of every intent can go in ahead of the rest.
    const perIntentHits: SliceHit[][] = perIntent.map(() => []);
    /** Whether a ready-made operation is the answer to each intent. */
    const led: boolean[] = perIntent.map(() => false);
    /** Root fields that an operation given in full calls: it describes them. */
    const summarized = new Set<string>();
    /** Root fields that matched an intent an operation already answers: named, not shown. */
    const alsoMatched: string[] = [];
    for (let rank = 0; rank < SCHEMA_HITS_PER_INTENT; rank += 1) {
      for (const [intentIndex, result] of perIntent.entries()) {
        const found = perIntentHits[intentIndex]!;
        const addHit = (hit: SliceHit) => found.push(hit);
        const operation = result.operations[rank];
        const schemaHit = result.schema[rank];
        if (operation && !operations.includes(operation.meta)) {
          if (rank === 0 || taken + sizeOf(operation.meta) <= textBudget) {
            operations.push(operation.meta);
            taken += sizeOf(operation.meta);
          } else {
            pushUnique(related, operation.meta);
          }
        }
        const note = result.notes[rank]?.meta;
        if (
          note &&
          !notes.includes(note) &&
          (rank === 0 || taken + noteSizeOf(note) <= textBudget)
        ) {
          notes.push(note);
          taken += noteSizeOf(note);
        }
        // A curated operation is the strongest signal of which root field answers the intent,
        // so its root fields lead the slice. Unless the schema has something that matches more
        // of what was asked: then the operation is only the nearest thing the catalog has, and
        // its types must not take the room of the better answer.
        const operationLeads =
          rank === 0 && !!operation && operation.coverage >= (schemaHit?.coverage ?? 0);
        if (rank === 0) {
          led[intentIndex] = operationLeads;
        }
        if (schemaHit && !led[intentIndex]) {
          addHit(schemaHit.meta);
        }
        if (rank === 0 && operation) {
          for (const rootField of operation.meta.rootFields) {
            const hit = this.resolveCoordinate(rootField);
            if (hit) {
              addHit(hit);
              // Unless the caller named the field: then it is shown as any named definition is.
              if (!seen.has(rootField)) {
                summarized.add(rootField);
              }
            }
          }
        }
        if (schemaHit && led[intentIndex]) {
          // The intent has its operation. What else the schema matched is worth room when it is
          // something to send with it: a filter field, an enum value. Another field is another
          // way to ask, and is named so that the caller can look it up.
          if (schemaHit.meta.kind === 'inputField' || schemaHit.meta.kind === 'enumValue') {
            addHit(schemaHit.meta);
          } else {
            pushUnique(alsoMatched, coordinateOf(schemaHit.meta));
          }
        }
      }
    }
    let leadingHits = 0;
    for (const found of perIntentHits) {
      const before = hits.length;
      if (found[0]) {
        addHit(found[0]);
      }
      leadingHits += hits.length - before;
    }
    const longest = Math.max(0, ...perIntentHits.map(found => found.length));
    for (let position = 1; position < longest; position += 1) {
      for (const found of perIntentHits) {
        if (found[position]) {
          addHit(found[position]!);
        }
      }
    }

    for (const result of perIntent) {
      for (const { meta } of result.related) {
        if (!operations.includes(meta)) {
          pushUnique(related, meta);
        }
      }
    }
    const inBrief = related.map(briefOf);

    if (!hits.length) {
      return {
        sdl: null,
        coordinates: [],
        operations,
        related: inBrief,
        notes,
        unknown,
        omitted: [],
      };
    }
    // The budget is for the whole answer. What the operations and notes take is not there for
    // the slice, down to a floor under which a slice says too little to write an operation from.
    const used =
      operations.reduce((sum, operation) => sum + sizeOf(operation), 0) +
      inBrief.reduce((sum, brief) => sum + briefSizeOf(brief), 0) +
      notes.reduce((sum, note) => sum + noteSizeOf(note), 0);
    const slice = buildSlice(this.schema, this.graph, hits, {
      budget: Math.max(budget - used, Math.min(budget, MIN_SLICE_BUDGET)),
      pinned: exactHits,
      leading: leadingHits,
      summarized,
      printedDirectives: this.printedDirectives,
      // A type asked for by name is shown whole; searching shows the usual cap.
      maxFields: exactHits > 0 ? 250 : 60,
    });
    const included = new Set(slice.included.map(coordinateOf));
    return {
      sdl: slice.sdl || null,
      coordinates: [...included],
      operations,
      related: inBrief,
      notes,
      unknown,
      omitted: [
        ...slice.omitted.map(coordinateOf),
        ...alsoMatched.filter(coordinate => !included.has(coordinate)),
      ].slice(0, MAX_REPORTED_OMITTED),
      ...(slice.sdl && slice.form !== 'normal'
        ? { detail: slice.form === 'call' ? ('inputs' as const) : ('names' as const) }
        : {}),
    };
  }

  private isMutationField(doc: SchemaDoc): boolean {
    return doc.kind === 'field' && doc.typeName === this.schema.getMutationType()?.name;
  }

  private isQueryField(doc: SchemaDoc): boolean {
    return doc.kind === 'field' && doc.typeName === this.schema.getQueryType()?.name;
  }

  /** `Type`, `Type.field` or `Enum.VALUE` to the thing it names, if it exists and is visible. */
  private resolveCoordinate(coordinate: string): SliceHit | null {
    const [typeName, memberName, ...rest] = coordinate.trim().split('.');
    if (!typeName || rest.length) {
      return null;
    }
    const type = this.schema.getType(typeName);
    if (!type || isIntrospectionType(type) || !this.graph.visibleTypes.has(type.name)) {
      return null;
    }
    if (!memberName) {
      // A root type too: `Query` or `Mutation` by name is the index of everything there is.
      return { kind: 'type', typeName };
    }
    if (isObjectType(type) || isInterfaceType(type)) {
      return type.getFields()[memberName] && this.graph.isFieldVisible(typeName, memberName)
        ? { kind: 'field', typeName, fieldName: memberName }
        : null;
    }
    if (isInputObjectType(type)) {
      return type.getFields()[memberName]
        ? { kind: 'inputField', typeName, fieldName: memberName }
        : null;
    }
    if (isEnumType(type)) {
      return type.getValue(memberName)
        ? { kind: 'enumValue', typeName, valueName: memberName }
        : null;
    }
    return null;
  }

  private *schemaDocuments() {
    const typeMap = this.schema.getTypeMap();
    for (const type of Object.values(typeMap)) {
      if (isIntrospectionType(type) || !this.graph.visibleTypes.has(type.name)) {
        continue;
      }
      if (isScalarType(type) && isSpecifiedScalarType(type)) {
        continue;
      }
      const isRoot = this.graph.isRootType(type.name);
      if (!isRoot) {
        yield {
          fields: {
            name: type.name,
            description: type.description ?? '',
            context: memberNames(type).join(' '),
          },
          meta: { kind: 'type', typeName: type.name } as SchemaDoc,
        };
      }
      if (isObjectType(type) || isInterfaceType(type)) {
        for (const field of Object.values(type.getFields())) {
          if (!this.graph.isFieldVisible(type.name, field.name) || field.deprecationReason) {
            continue;
          }
          const returned = getNamedType(field.type);
          const context = [returned.name];
          for (const arg of field.args) {
            if (arg.deprecationReason) {
              continue;
            }
            const argType = getNamedType(arg.type);
            context.push(arg.name, arg.description ?? '', argType.name);
            if (isRoot && isInputObjectType(argType)) {
              // A root field is found by what its filter can do: `allCharges` by `byTags`.
              context.push(...memberNames(argType));
            }
          }
          if (isRoot) {
            context.push(returned.description ?? '');
          } else {
            context.push(type.name);
          }
          yield {
            fields: {
              name: field.name,
              description: field.description ?? '',
              context: context.join(' '),
            },
            // Root fields are what a caller starts from, so they win ties.
            boost: isRoot ? 1.6 : 0.8,
            meta: { kind: 'field', typeName: type.name, fieldName: field.name } as SchemaDoc,
          };
        }
      } else if (isInputObjectType(type)) {
        for (const field of Object.values(type.getFields())) {
          // What is deprecated is not offered: an agent would find it and send it.
          if (field.deprecationReason) {
            continue;
          }
          yield {
            fields: {
              name: field.name,
              description: field.description ?? '',
              context: `${type.name} ${getNamedType(field.type).name}`,
            },
            boost: 0.6,
            meta: { kind: 'inputField', typeName: type.name, fieldName: field.name } as SchemaDoc,
          };
        }
      } else if (isEnumType(type)) {
        for (const value of type.getValues()) {
          if (value.deprecationReason) {
            continue;
          }
          yield {
            fields: {
              name: value.name,
              description: value.description ?? '',
              context: type.name,
            },
            boost: 0.7,
            meta: { kind: 'enumValue', typeName: type.name, valueName: value.name } as SchemaDoc,
          };
        }
      }
    }
  }

  private readOperation(
    source: OperationSource,
    onInvalid: SchemaSearchOptions['onInvalidOperation'],
  ): CatalogOperation | null {
    let document: DocumentNode;
    try {
      document = parse(source.document);
    } catch (error) {
      onInvalid?.('(unparsable)', [(error as Error).message]);
      return null;
    }
    const definitions = document.definitions.filter(
      (definition): definition is OperationDefinitionNode =>
        definition.kind === Kind.OPERATION_DEFINITION,
    );
    const operation = definitions[0];
    const name = operation?.name?.value;
    if (!operation || !name || definitions.length !== 1 || operation.operation === 'subscription') {
      onInvalid?.(name ?? '(unnamed)', ['a catalog document needs exactly one named operation']);
      return null;
    }
    const errors = validate(this.schema, document);
    if (errors.length) {
      onInvalid?.(
        name,
        errors.map(error => error.message),
      );
      return null;
    }
    const rootTypeName =
      operation.operation === 'mutation'
        ? this.schema.getMutationType()?.name
        : this.schema.getQueryType()?.name;
    const rootFields: string[] = [];
    if (rootTypeName) {
      for (const fieldName of rootFieldNamesOf(document, operation)) {
        if (!this.graph.isFieldVisible(rootTypeName, fieldName)) {
          onInvalid?.(name, [`${rootTypeName}.${fieldName} is not visible`]);
          return null;
        }
        pushUnique(rootFields, `${rootTypeName}.${fieldName}`);
      }
    }
    return {
      name,
      kind: operation.operation,
      description: descriptionOf(operation).replace(/\s+/g, ' ').trim(),
      variables: (operation.variableDefinitions ?? []).map(variable => print(variable)).join(', '),
      rootFields,
      document: source.document.trim(),
    };
  }
}

/**
 * Names of the root fields an operation selects, through fragments as well as directly: a hidden
 * mutation spread in from a fragment is still a hidden mutation. `__typename` is not a root field
 * of the schema and is left out.
 */
/**
 * The root fields the operations call, as `Query.charges`. Read before the operations are
 * validated (which needs the graph these fields order), so a document that does not parse or
 * names a field that is not there simply adds nothing.
 */
function rootFieldsCalledBy(
  schema: GraphQLSchema,
  operations: readonly OperationSource[],
): Set<string> {
  const called = new Set<string>();
  for (const source of operations) {
    let document: DocumentNode;
    try {
      document = parse(source.document);
    } catch {
      continue;
    }
    for (const definition of document.definitions) {
      if (definition.kind !== Kind.OPERATION_DEFINITION) {
        continue;
      }
      const root =
        definition.operation === 'mutation' ? schema.getMutationType() : schema.getQueryType();
      for (const fieldName of root ? rootFieldNamesOf(document, definition) : []) {
        called.add(`${root!.name}.${fieldName}`);
      }
    }
  }
  return called;
}

function rootFieldNamesOf(document: DocumentNode, operation: OperationDefinitionNode): string[] {
  const names: string[] = [];
  const seenFragments = new Set<string>();
  const walk = (selectionSet: SelectionSetNode) => {
    for (const selection of selectionSet.selections) {
      if (selection.kind === Kind.FIELD) {
        if (!selection.name.value.startsWith('__')) {
          names.push(selection.name.value);
        }
      } else if (selection.kind === Kind.INLINE_FRAGMENT) {
        walk(selection.selectionSet);
      } else if (!seenFragments.has(selection.name.value)) {
        seenFragments.add(selection.name.value);
        for (const definition of document.definitions) {
          if (
            definition.kind === Kind.FRAGMENT_DEFINITION &&
            definition.name.value === selection.name.value
          ) {
            walk(definition.selectionSet);
          }
        }
      }
    }
  };
  walk(operation.selectionSet);
  return names;
}

/** The description of an executable definition (September 2025 GraphQL), when the parser kept it. */
function descriptionOf(operation: OperationDefinitionNode): string {
  const described = operation as OperationDefinitionNode & { description?: { value: string } };
  return described.description?.value ?? '';
}

/** The names a type is found by: its members, without the deprecated ones. */
function memberNames(type: GraphQLNamedType): string[] {
  if (isObjectType(type) || isInterfaceType(type) || isInputObjectType(type)) {
    return Object.values(type.getFields())
      .filter(field => !field.deprecationReason)
      .map(field => field.name);
  }
  if (isEnumType(type)) {
    return type
      .getValues()
      .filter(value => !value.deprecationReason)
      .map(value => value.name);
  }
  if (isUnionType(type)) {
    return type.getTypes().map(member => member.name);
  }
  return [];
}

const SUMMARY_LENGTH = 200;

function briefOf(operation: CatalogOperation): RelatedOperation {
  const sentence = operation.description.match(/^.*?[.!?](?=\s|$)/)?.[0] ?? operation.description;
  return {
    name: operation.name,
    kind: operation.kind,
    variables: operation.variables,
    summary:
      sentence.length > SUMMARY_LENGTH ? `${sentence.slice(0, SUMMARY_LENGTH - 1)}…` : sentence,
  };
}

/** The hits with each score multiplied by a factor, best first again. */
function rerank<T extends { score: number }>(hits: T[], factorOf: (hit: T) => number): T[] {
  return hits
    .map(hit => ({ ...hit, score: hit.score * factorOf(hit) }))
    .sort((a, b) => b.score - a.score);
}

function cut<T extends { score: number }>(hits: T[], cutoff = RELATIVE_CUTOFF): T[] {
  const best = hits[0]?.score ?? 0;
  return hits.filter(hit => hit.score >= best * cutoff);
}

function pushUnique<T>(list: T[], item: T): void {
  if (!list.includes(item)) {
    list.push(item);
  }
}

export function coordinateOf(hit: SliceHit): string {
  switch (hit.kind) {
    case 'type':
      return hit.typeName;
    case 'enumValue':
      return `${hit.typeName}.${hit.valueName}`;
    default:
      return `${hit.typeName}.${hit.fieldName}`;
  }
}
