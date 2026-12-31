import {
  getNamedType,
  isInterfaceType,
  isObjectType,
  Kind,
  type DocumentNode,
  type FragmentDefinitionNode,
  type GraphQLNamedType,
  type GraphQLSchema,
  type OperationDefinitionNode,
  type SelectionSetNode,
} from 'graphql';

/** A field of a type, by name. */
export interface SelectedField {
  typeName: string;
  fieldName: string;
}

/**
 * The fields an operation selects, at the root and below it, through fragments as well as
 * directly: each one once, in the order written.
 *
 * - The type is the one the selection is on. A field selected on an interface is listed as the
 *   interface's, not as that of each type it may turn out to be.
 * - `@skip` and `@include` are not evaluated: a field that might be selected is.
 * - Introspection (`__typename`, `__schema`) is left out.
 * - What the schema does not have is passed over, so a document need not be valid.
 */
export function selectedFields(
  schema: GraphQLSchema,
  document: DocumentNode,
  operation: OperationDefinitionNode,
): SelectedField[] {
  const selected = new Map<string, SelectedField>();
  const fragments = new Map<string, FragmentDefinitionNode>();
  for (const definition of document.definitions) {
    if (definition.kind === Kind.FRAGMENT_DEFINITION) {
      fragments.set(definition.name.value, definition);
    }
  }

  const walk = (type: GraphQLNamedType | null | undefined, { selections }: SelectionSetNode) => {
    for (const selection of selections) {
      if (selection.kind === Kind.INLINE_FRAGMENT) {
        const { typeCondition } = selection;
        walk(
          typeCondition ? schema.getType(typeCondition.name.value) : type,
          selection.selectionSet,
        );
      } else if (selection.kind === Kind.FRAGMENT_SPREAD) {
        // Its fields are those of the type it names, so they are the same wherever it is spread.
        const fragment = fragments.get(selection.name.value);
        if (fragment) {
          fragments.delete(selection.name.value);
          walk(schema.getType(fragment.typeCondition.name.value), fragment.selectionSet);
        }
      } else if (isObjectType(type) || isInterfaceType(type)) {
        const field = type.getFields()[selection.name.value];
        if (field) {
          const coordinate = `${type.name}.${field.name}`;
          if (!selected.has(coordinate)) {
            selected.set(coordinate, { typeName: type.name, fieldName: field.name });
          }
          if (selection.selectionSet) {
            walk(getNamedType(field.type), selection.selectionSet);
          }
        }
      }
    }
  };
  walk(schema.getRootType(operation.operation), operation.selectionSet);
  return [...selected.values()];
}
