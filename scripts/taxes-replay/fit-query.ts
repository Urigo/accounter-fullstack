import {
  isInputObjectType,
  isListType,
  isNonNullType,
  Kind,
  parse,
  print,
  typeFromAST,
  TypeInfo,
  validate,
  visit,
  visitWithTypeInfo,
  type GraphQLInputType,
  type GraphQLSchema,
} from 'graphql';

/**
 * The replay asks each version of the server the same questions, but the two versions need not have
 * the same API: a field, an argument or a whole report can exist in only one of them. Before a
 * query is sent, it is cut down to what that version's schema has, and what was cut is returned, so
 * the comparison can say "only in head" instead of failing on a validation error.
 */

export type FittedQuery =
  | {
      available: true;
      query: string;
      variables: Record<string, unknown>;
      /** What the schema lacks, as `rootField.field.sub` paths (`field(arg)` for an argument). */
      skipped: string[];
    }
  /** `missing`: the schema has no such query at all, as opposed to one the replay's does not fit. */
  | { available: false; missing: boolean; reason: string };

function fitInputValue(
  value: unknown,
  type: GraphQLInputType,
  path: string,
  skipped: string[],
): unknown {
  if (value === null || value === undefined) {
    return value;
  }
  if (isNonNullType(type)) {
    return fitInputValue(value, type.ofType, path, skipped);
  }
  if (isListType(type)) {
    return Array.isArray(value)
      ? value.map(item => fitInputValue(item, type.ofType, path, skipped))
      : fitInputValue(value, type.ofType, path, skipped);
  }
  if (isInputObjectType(type) && typeof value === 'object') {
    const fields = type.getFields();
    const fitted: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(value)) {
      const field = fields[key];
      if (field) {
        fitted[key] = fitInputValue(inner, field.type, `${path}.${key}`, skipped);
      } else {
        skipped.push(`${path}.${key}`);
      }
    }
    return fitted;
  }
  return value;
}

export function fitQuery(
  schema: GraphQLSchema,
  query: string,
  variables: Record<string, unknown>,
): FittedQuery {
  const typeInfo = new TypeInfo(schema);
  const skipped: string[] = [];
  const fields: string[] = [];
  const here = (name: string) => [...fields, name].join('.');

  const fitted = visit(
    parse(query),
    visitWithTypeInfo(typeInfo, {
      Field: {
        enter(node) {
          if (node.name.value !== '__typename' && !typeInfo.getFieldDef()) {
            skipped.push(here(node.name.value));
            return null;
          }
          fields.push(node.name.value);
          return undefined;
        },
        leave(node) {
          fields.pop();
          // A field of an object type whose every sub-field was cut cannot be selected.
          return node.selectionSet?.selections.length === 0 ? null : undefined;
        },
      },
      Argument: {
        enter(node) {
          if (!typeInfo.getArgument()) {
            skipped.push(`${fields.join('.')}(${node.name.value})`);
            return null;
          }
          return undefined;
        },
      },
      InlineFragment: {
        enter(node) {
          const name = node.typeCondition?.name.value;
          if (name && !schema.getType(name)) {
            skipped.push(here(`on ${name}`));
            return null;
          }
          return undefined;
        },
        leave(node) {
          return node.selectionSet.selections.length === 0 ? null : undefined;
        },
      },
    }),
  );

  const operation = fitted.definitions.find(node => node.kind === Kind.OPERATION_DEFINITION);
  if (!operation || operation.selectionSet.selections.length === 0) {
    return {
      available: false,
      missing: true,
      reason: `this version has no ${skipped[0] ?? 'such'} query`,
    };
  }

  // Variables the cut query no longer uses would fail validation; those it uses are cut to the
  // input fields this schema has.
  const used = new Set<string>();
  visit(operation.selectionSet, { Variable: node => void used.add(node.name.value) });
  const fittedVariables: Record<string, unknown> = {};
  const withVariables = visit(fitted, {
    VariableDefinition(node) {
      const name = node.variable.name.value;
      if (!used.has(name)) {
        return null;
      }
      const type = typeFromAST(schema, node.type);
      fittedVariables[name] = type
        ? fitInputValue(variables[name], type as GraphQLInputType, `$${name}`, skipped)
        : variables[name];
      return undefined;
    },
  });

  const errors = validate(schema, withVariables);
  if (errors.length) {
    return {
      available: false,
      missing: false,
      reason: `the replay's query does not fit this version's API: ${errors[0].message}`,
    };
  }
  return { available: true, query: print(withVariables), variables: fittedVariables, skipped };
}
