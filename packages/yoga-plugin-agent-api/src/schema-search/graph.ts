import {
  getNamedType,
  isInputObjectType,
  isInterfaceType,
  isIntrospectionType,
  isLeafType,
  isObjectType,
  isUnionType,
  type GraphQLField,
  type GraphQLNamedType,
  type GraphQLSchema,
} from 'graphql';

/** One step on the way from a root type down to a type: `parentType.fieldName`. */
export interface PathStep {
  typeName: string;
  fieldName: string;
}

/** Where an input type or an enum is used, so a slice can show how to reach it. */
export type Usage =
  | { kind: 'argument'; typeName: string; fieldName: string }
  | { kind: 'inputField'; inputTypeName: string }
  | { kind: 'output'; typeName: string; fieldName: string };

export interface SchemaGraph {
  /** Root types in the order paths prefer them: Query first, then Mutation. */
  rootTypeNames: string[];
  /** Every type that visible fields lead to from a root type, including through arguments. */
  visibleTypes: Set<string>;
  /** Shortest field path from a root type to each reachable output type, a preferred root field first. */
  pathTo: Map<string, PathStep[]>;
  /** First place each input type, enum or scalar is used, a preferred root field first. */
  usage: Map<string, Usage>;
  isRootType(typeName: string): boolean;
  isFieldVisible(typeName: string, fieldName: string): boolean;
}

/**
 * Whether a field of an object type or interface is shown. A type has every field of the
 * interfaces it implements, so a field hidden on a type has to be hidden on those as well.
 */
export type FieldVisibility = (coordinate: { typeName: string; fieldName: string }) => boolean;

/**
 * Walks the schema once from its root fields. What it finds decides what search can return: a type
 * no visible field leads to is not indexed, so hiding a mutation also hides the input types only
 * it uses.
 */
export function buildSchemaGraph(
  schema: GraphQLSchema,
  isVisible: FieldVisibility = () => true,
  preferredRootFields: ReadonlySet<string> = new Set(),
): SchemaGraph {
  const rootTypes = [schema.getQueryType(), schema.getMutationType()].filter(
    (type): type is NonNullable<typeof type> => !!type,
  );
  const rootTypeNames = rootTypes.map(type => type.name);
  const rootNames = new Set(rootTypeNames);

  const isFieldVisible = (typeName: string, fieldName: string) =>
    !fieldName.startsWith('__') && isVisible({ typeName, fieldName });

  const visibleTypes = new Set<string>();
  const pathTo = new Map<string, PathStep[]>();
  const usage = new Map<string, Usage>();

  const noteUsage = (type: GraphQLNamedType, where: Usage) => {
    if (!usage.has(type.name)) {
      usage.set(type.name, where);
    }
  };

  /** Input side: an argument's or input field's type, and everything nested in it. */
  const visitInput = (type: GraphQLNamedType, where: Usage) => {
    noteUsage(type, where);
    if (visibleTypes.has(type.name)) {
      return;
    }
    visibleTypes.add(type.name);
    if (isInputObjectType(type)) {
      for (const field of Object.values(type.getFields())) {
        visitInput(getNamedType(field.type), { kind: 'inputField', inputTypeName: type.name });
      }
    }
  };

  // Breadth-first over output types, so the first path found to a type is a shortest one, and one
  // through Query is found before one through Mutation.
  const queue: Array<{ type: GraphQLNamedType; path: PathStep[] }> = [];
  const enqueue = (type: GraphQLNamedType, path: PathStep[]) => {
    if (isIntrospectionType(type) || pathTo.has(type.name)) {
      return;
    }
    pathTo.set(type.name, path);
    visibleTypes.add(type.name);
    queue.push({ type, path });
  };

  const visitField = (
    parentName: string,
    field: GraphQLField<unknown, unknown>,
    path: PathStep[],
  ) => {
    const step = { typeName: parentName, fieldName: field.name };
    for (const arg of field.args) {
      visitInput(getNamedType(arg.type), { kind: 'argument', ...step });
    }
    const returned = getNamedType(field.type);
    if (isLeafType(returned)) {
      noteUsage(returned, { kind: 'output', ...step });
    }
    enqueue(returned, [...path, step]);
  };

  for (const root of rootTypes) {
    visibleTypes.add(root.name);
    pathTo.set(root.name, []);
  }
  for (const root of rootTypes) {
    // Several root fields can lead to one type, and the first one visited is the way a slice
    // shows to it. A preferred field (one a reviewed operation calls) goes first, so that the
    // schema shown next to an operation is the schema that operation uses.
    const fields = Object.values(root.getFields()).filter(field =>
      isFieldVisible(root.name, field.name),
    );
    const preferred = fields.filter(field => preferredRootFields.has(`${root.name}.${field.name}`));
    const others = fields.filter(field => !preferredRootFields.has(`${root.name}.${field.name}`));
    for (const field of [...preferred, ...others]) {
      visitField(root.name, field, []);
    }
  }
  for (let next = queue.shift(); next; next = queue.shift()) {
    const { type, path } = next;
    if (isObjectType(type) || isInterfaceType(type)) {
      for (const field of Object.values(type.getFields())) {
        if (isFieldVisible(type.name, field.name)) {
          visitField(type.name, field, path);
        }
      }
      for (const implemented of type.getInterfaces()) {
        enqueue(implemented, path);
      }
    }
    if (isInterfaceType(type) || isUnionType(type)) {
      // A concrete type is reached where its interface or union is: the path names fields only.
      for (const possible of schema.getPossibleTypes(type)) {
        enqueue(possible, path);
      }
    }
  }

  return {
    rootTypeNames,
    visibleTypes,
    pathTo,
    usage,
    isRootType: typeName => rootNames.has(typeName),
    isFieldVisible,
  };
}
