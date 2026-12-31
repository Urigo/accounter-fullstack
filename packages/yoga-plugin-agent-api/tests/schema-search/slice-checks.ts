import {
  astFromValue,
  buildSchema,
  isEnumType,
  isInputObjectType,
  isInterfaceType,
  isIntrospectionType,
  isObjectType,
  isRequiredArgument,
  isScalarType,
  isSpecifiedDirective,
  isSpecifiedScalarType,
  isUnionType,
  print,
  validateSchema,
  type GraphQLArgument,
  type GraphQLInputField,
  type GraphQLSchema,
} from 'graphql';
import type { SliceHit } from '../../src/schema-search/slice.js';

/**
 * What `validateSchema` says about a document that has no `type Query`. A slice built for a
 * mutation alone has none: see the `it.fails` test in `slice.test.ts`. Every other problem is
 * reported by `sliceProblems` as it is.
 */
export const MISSING_QUERY_ROOT = 'Query root type must be provided.';

/**
 * Why a slice is not a valid schema document on its own, or an empty list. It is parsed and built
 * with full SDL validation (`assumeValid: false`) and then checked with `validateSchema`.
 */
export function sliceProblems(sdl: string): string[] {
  let schema: GraphQLSchema;
  try {
    schema = buildSchema(sdl, { assumeValid: false });
  } catch (error) {
    return [`does not build: ${(error as Error).message}`];
  }
  return validateSchema(schema).map(error => error.message);
}

/** As `sliceProblems`, without the one problem a slice with no query has by construction. */
export function sliceProblemsBesidesMissingQuery(sdl: string): string[] {
  return sliceProblems(sdl).filter(problem => problem !== MISSING_QUERY_ROOT);
}

/** The default value as the document wrote it (every schema in these tests is built from SDL). */
const writtenDefault = ({ astNode }: GraphQLArgument | GraphQLInputField): string | null =>
  astNode?.defaultValue ? print(astNode.defaultValue) : null;

/**
 * Whether the slice wrote the default value the schema has. Compared as written, not as built: a
 * default such as `{field: DATE, descending: true}` cannot be built against an input type the
 * slice shows only part of, and is still the right thing to print.
 */
const sameDefault = (
  sliced: GraphQLArgument | GraphQLInputField,
  original: GraphQLArgument | GraphQLInputField,
) => {
  const written = writtenDefault(sliced);
  if (written === writtenDefault(original)) {
    return true;
  }
  // graphql 16 has only the coerced default, with the defaults of the input type's own fields
  // filled in. Always empty in 17.
  const coerced =
    original.defaultValue === undefined ? null : astFromValue(original.defaultValue, original.type);
  return coerced ? written === print(coerced) : false;
};

/**
 * Everything in `slice` that the full schema does not have, or has with another signature.
 * An empty list means an operation written against the slice means the same against the schema:
 * every type, field, argument, input field, enum value, union member, implemented interface and
 * directive exists there with the same type, and no argument a caller must send was left out.
 */
export function subsetProblems(slice: GraphQLSchema, full: GraphQLSchema): string[] {
  const problems: string[] = [];
  for (const type of Object.values(slice.getTypeMap())) {
    if (isIntrospectionType(type) || (isScalarType(type) && isSpecifiedScalarType(type))) {
      continue;
    }
    const original = full.getType(type.name);
    if (!original) {
      problems.push(`${type.name} is not in the schema`);
      continue;
    }
    if (original.constructor !== type.constructor) {
      problems.push(`${type.name} is another kind of type in the schema`);
      continue;
    }
    if ((isObjectType(type) || isInterfaceType(type)) && original instanceof type.constructor) {
      const originalFields = (original as typeof type).getFields();
      for (const field of Object.values(type.getFields())) {
        const originalField = originalFields[field.name];
        const where = `${type.name}.${field.name}`;
        if (!originalField) {
          problems.push(`${where} is not in the schema`);
          continue;
        }
        if (String(field.type) !== String(originalField.type)) {
          problems.push(`${where} is ${field.type}, the schema has ${originalField.type}`);
        }
        if (!!field.deprecationReason !== !!originalField.deprecationReason) {
          problems.push(`${where} differs in deprecation`);
        }
        for (const arg of field.args) {
          const originalArg = originalField.args.find(candidate => candidate.name === arg.name);
          if (!originalArg) {
            problems.push(`${where}(${arg.name}:) is not in the schema`);
          } else if (String(arg.type) !== String(originalArg.type)) {
            problems.push(`${where}(${arg.name}:) is ${arg.type}, not ${originalArg.type}`);
          } else if (!sameDefault(arg, originalArg)) {
            problems.push(`${where}(${arg.name}:) has another default value`);
          }
        }
        for (const originalArg of originalField.args) {
          if (
            isRequiredArgument(originalArg) &&
            !field.args.some(arg => arg.name === originalArg.name)
          ) {
            problems.push(`${where} lost its required argument ${originalArg.name}`);
          }
        }
      }
      const originalInterfaces = (original as typeof type).getInterfaces().map(i => i.name);
      for (const implemented of type.getInterfaces()) {
        if (!originalInterfaces.includes(implemented.name)) {
          problems.push(`${type.name} does not implement ${implemented.name} in the schema`);
        }
      }
    } else if (isInputObjectType(type) && isInputObjectType(original)) {
      const originalFields = original.getFields();
      if (type.isOneOf !== original.isOneOf) {
        problems.push(`${type.name} differs in @oneOf`);
      }
      for (const field of Object.values(type.getFields())) {
        const originalField = originalFields[field.name];
        const where = `${type.name}.${field.name}`;
        if (!originalField) {
          problems.push(`${where} is not in the schema`);
        } else if (String(field.type) !== String(originalField.type)) {
          problems.push(`${where} is ${field.type}, the schema has ${originalField.type}`);
        } else if (!sameDefault(field, originalField)) {
          problems.push(`${where} has another default value`);
        }
      }
    } else if (isEnumType(type) && isEnumType(original)) {
      for (const value of type.getValues()) {
        const originalValue = original.getValue(value.name);
        if (!originalValue) {
          problems.push(`${type.name}.${value.name} is not in the schema`);
        } else if (!!value.deprecationReason !== !!originalValue.deprecationReason) {
          problems.push(`${type.name}.${value.name} differs in deprecation`);
        }
      }
    } else if (isUnionType(type) && isUnionType(original)) {
      const originalMembers = original.getTypes().map(member => member.name);
      for (const member of type.getTypes()) {
        if (!originalMembers.includes(member.name)) {
          problems.push(`${member.name} is not a member of ${type.name} in the schema`);
        }
      }
    }
  }

  for (const directive of slice.getDirectives()) {
    if (isSpecifiedDirective(directive)) {
      continue;
    }
    const original = full.getDirective(directive.name);
    const where = `@${directive.name}`;
    if (!original) {
      problems.push(`${where} is not in the schema`);
      continue;
    }
    if (directive.isRepeatable !== original.isRepeatable) {
      problems.push(`${where} differs in repeatable`);
    }
    if ([...directive.locations].sort().join() !== [...original.locations].sort().join()) {
      problems.push(`${where} differs in locations`);
    }
    const signature = (args: readonly GraphQLArgument[]) =>
      args.map(arg => `${arg.name}: ${arg.type} = ${writtenDefault(arg)}`).join(', ');
    if (signature(directive.args) !== signature(original.args)) {
      problems.push(`${where} differs in arguments`);
    }
  }

  for (const [operation, root] of [
    ['query', slice.getQueryType()],
    ['mutation', slice.getMutationType()],
  ] as const) {
    const originalRoot = operation === 'query' ? full.getQueryType() : full.getMutationType();
    if (root && root.name !== originalRoot?.name) {
      problems.push(`the ${operation} root is ${root.name}, the schema has ${originalRoot?.name}`);
    }
  }
  return problems;
}

/** Names of the types a slice defines, built-in scalars aside. */
export function definedTypeNames(slice: GraphQLSchema): string[] {
  return Object.values(slice.getTypeMap())
    .filter(
      type => !isIntrospectionType(type) && !(isScalarType(type) && isSpecifiedScalarType(type)),
    )
    .map(type => type.name);
}

/** Every hit a schema can be asked for: each type, field, input field and enum value. */
export function allHitsOf(schema: GraphQLSchema): SliceHit[] {
  const hits: SliceHit[] = [];
  for (const type of Object.values(schema.getTypeMap())) {
    if (isIntrospectionType(type)) {
      continue;
    }
    hits.push({ kind: 'type', typeName: type.name });
    if (isObjectType(type) || isInterfaceType(type)) {
      for (const fieldName of Object.keys(type.getFields())) {
        hits.push({ kind: 'field', typeName: type.name, fieldName });
      }
    } else if (isInputObjectType(type)) {
      for (const fieldName of Object.keys(type.getFields())) {
        hits.push({ kind: 'inputField', typeName: type.name, fieldName });
      }
    } else if (isEnumType(type)) {
      for (const value of type.getValues()) {
        hits.push({ kind: 'enumValue', typeName: type.name, valueName: value.name });
      }
    }
  }
  return hits;
}

/** A small seeded generator (mulberry32), so a failing combination can be reproduced. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d_2b_79_f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

export function pick<T>(random: () => number, items: readonly T[]): T {
  return items[Math.floor(random() * items.length)]!;
}
