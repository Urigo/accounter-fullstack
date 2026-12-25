import {
  isEnumType,
  isInputObjectType,
  isListType,
  isNonNullType,
  typeFromAST,
  type GraphQLInputType,
  type GraphQLSchema,
  type OperationDefinitionNode,
} from 'graphql';

/**
 * Values for the variables of an operation nobody wrote variables for: a test that runs documents
 * it did not write (the web client's own) needs something to send with each.
 *
 * A value is chosen by the variable's type and its name, so that `$chargeId` is a charge the test
 * seeded and `$fromDate` a date its data lives on. A required variable always gets a value. An
 * optional one gets a value only where a name says which record it means (an id), and is left out
 * otherwise, so filters stay at their defaults.
 */
export type KnownValues = {
  /** The id for a `UUID` (or id-carrying `String`) of this name; `undefined` when none fits. */
  id(name: string): string | undefined;
  /** The id a required `UUID` gets when its name fits nothing. */
  fallbackId: string;
  /** A day inside the period the test's data covers, as `yyyy-mm-dd`. */
  date: { from: string; to: string; yearStart: string; yearEnd: string };
  year: number;
  /** The month of the data, 1 to 12. */
  month: number;
};

export function synthesizeVariables(
  schema: GraphQLSchema,
  operation: OperationDefinitionNode,
  known: KnownValues,
): Record<string, unknown> {
  const variables: Record<string, unknown> = {};
  for (const definition of operation.variableDefinitions ?? []) {
    const type = typeFromAST(schema, definition.type) as GraphQLInputType | undefined;
    if (!type) {
      continue;
    }
    const required = isNonNullType(type) && definition.defaultValue === undefined;
    const value = valueFor(definition.variable.name.value, type, required, known);
    if (value !== undefined) {
      variables[definition.variable.name.value] = value;
    }
  }
  return variables;
}

function valueFor(
  name: string,
  type: GraphQLInputType,
  required: boolean,
  known: KnownValues,
): unknown {
  if (isNonNullType(type)) {
    return valueFor(name, type.ofType, required, known);
  }
  if (isListType(type)) {
    const item = valueFor(name, type.ofType, required, known);
    if (item === undefined) {
      return required ? [] : undefined;
    }
    return [item];
  }
  if (isEnumType(type)) {
    return required ? type.getValues()[0]!.name : undefined;
  }
  if (isInputObjectType(type)) {
    if (!required) {
      return undefined;
    }
    const value: Record<string, unknown> = {};
    for (const field of Object.values(type.getFields())) {
      const fieldRequired = isNonNullType(field.type) && field.defaultValue === undefined;
      const fieldValue = valueFor(field.name, field.type, fieldRequired, known);
      if (fieldValue !== undefined) {
        value[field.name] = fieldValue;
      }
    }
    return value;
  }
  return scalarFor(name, type.name, required, known);
}

function scalarFor(name: string, type: string, required: boolean, known: KnownValues): unknown {
  switch (type) {
    case 'UUID':
      return known.id(name) ?? (required ? known.fallbackId : undefined);
    case 'ID':
      return required ? (known.id(name) ?? known.fallbackId) : undefined;
    case 'TimelessDate':
      if (!required) {
        return undefined;
      }
      if (/yearEnd/i.test(name)) {
        return known.date.yearEnd;
      }
      if (/^year/i.test(name)) {
        return known.date.yearStart;
      }
      return /^to|end|until/i.test(name) ? known.date.to : known.date.from;
    case 'Int':
      if (!required) {
        return undefined;
      }
      if (/year/i.test(name)) {
        return known.year;
      }
      return /month/i.test(name) ? known.month : 10;
    case 'Float':
      return required ? 1 : undefined;
    case 'Boolean':
      return required ? true : undefined;
    case 'String':
      if (/id$/i.test(name)) {
        return known.id(name) ?? (required ? known.fallbackId : undefined);
      }
      if (!required) {
        return undefined;
      }
      if (/month|period/i.test(name)) {
        return `${known.year}-${String(known.month).padStart(2, '0')}`;
      }
      return 'read-only-role-test';
    default:
      // Another custom scalar (a date-time, a URL): nothing to guess from. A required one makes
      // the operation fail variable coercion, which the caller reports.
      return undefined;
  }
}
