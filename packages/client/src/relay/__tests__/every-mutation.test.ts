// @vitest-environment node

import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  buildASTSchema,
  execute,
  getNamedType,
  isEnumType,
  isInputObjectType,
  isLeafType,
  isListType,
  isNonNullType,
  parse,
  typeFromAST,
  type GraphQLInputType,
  type GraphQLOutputType,
  type OperationDefinitionNode,
} from 'graphql';
import { type ConcreteRequest, type MutationParameters } from 'relay-runtime';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestEnvironment } from '../testing-environment.js';
import { mutate, type MutationNode } from '../use-mutation.js';

/**
 * A mutation's answer goes through Relay's store before a hook sees it: it is filed by type and id,
 * then read back. This sends every mutation of the app through that path, once per type each of its
 * unions and interfaces can be, with an answer made up from the schema, and checks that the hook
 * reads what the server sent.
 */

const { current } = vi.hoisted(() => ({ current: { environment: null as unknown } }));
vi.mock('../environment.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  getRelayEnvironment: () => current.environment,
}));

const ARTIFACTS = path.join(import.meta.dirname, '../__generated__');
const sdl = parse(
  readFileSync(path.join(import.meta.dirname, '../../../../../schema.graphql'), 'utf8'),
);
const schema = buildASTSchema(
  {
    ...sdl,
    // `execute` refuses a schema that has these two, and no mutation uses them.
    definitions: sdl.definitions.filter(
      node =>
        node.kind !== 'DirectiveDefinition' || !['defer', 'stream'].includes(node.name.value),
    ),
  },
  { assumeValid: true },
);

const artifacts = import.meta.glob<{ default: ConcreteRequest }>('../__generated__/*.graphql.ts');
const mutations = readdirSync(ARTIFACTS)
  .filter(file => file.endsWith('Mutation.graphql.ts'))
  .toSorted();

let count = 0;

/** A value no other field has, so that a mix-up between two fields or two objects shows. */
function leaf(type: GraphQLOutputType | GraphQLInputType): unknown {
  const named = getNamedType(type);
  count += 1;
  if (isEnumType(named)) {
    const values = named.getValues();
    return values[count % values.length]!.value;
  }
  switch (named.name) {
    case 'Int':
    case 'Float':
      return count;
    case 'Boolean':
      return count % 2 === 0;
    default:
      return `${named.name}-${count}`;
  }
}

function output(type: GraphQLOutputType): unknown {
  if (isNonNullType(type)) {
    return output(type.ofType);
  }
  if (isListType(type)) {
    return [output(type.ofType), output(type.ofType)];
  }
  return isLeafType(type) ? leaf(type) : {};
}

function input(type: GraphQLInputType): unknown {
  if (isNonNullType(type)) {
    return input(type.ofType);
  }
  if (isListType(type)) {
    return [input(type.ofType)];
  }
  if (isInputObjectType(type)) {
    return Object.fromEntries(
      Object.values(type.getFields())
        .filter(field => isNonNullType(field.type))
        .map(field => [field.name, input(field.type)]),
    );
  }
  return leaf(type);
}

/** The server's answer when every union and interface in it is the `turn`th of its types. */
function answer(text: string, turn: number): { data: Record<string, unknown>; turns: number } {
  const document = parse(text);
  const operation = document.definitions.find(
    (node): node is OperationDefinitionNode => node.kind === 'OperationDefinition',
  )!;
  let turns = 1;
  const result = execute({
    schema,
    document,
    variableValues: Object.fromEntries(
      (operation.variableDefinitions ?? []).map(({ variable, type }) => [
        variable.name.value,
        input(typeFromAST(schema, type as never) as GraphQLInputType),
      ]),
    ),
    fieldResolver: (_source, _args, _context, info) => output(info.returnType),
    typeResolver: (_value, _context, _info, abstractType) => {
      const types = schema.getPossibleTypes(abstractType);
      turns = Math.max(turns, types.length);
      return types[turn % types.length]!.name;
    },
  });
  const { data, errors } = result as Exclude<typeof result, Promise<unknown>>;
  expect(errors).toBeUndefined();
  // As it arrives: plain JSON.
  return { data: JSON.parse(JSON.stringify(data)) as Record<string, unknown>, turns };
}

/** Relay's own additions to what a hook reads: which record it came from, and masked fragments. */
const isRelayKey = (key: string): boolean => key.startsWith('__') && key !== '__typename';

/** Every place where the hook reads something other than what the server sent. */
function differences(read: unknown, sent: unknown, at = 'data'): string[] {
  if (Array.isArray(read) && Array.isArray(sent)) {
    return read.length === sent.length
      ? read.flatMap((item, index) => differences(item, sent[index], `${at}[${index}]`))
      : [`${at}: ${read.length} items of ${sent.length}`];
  }
  if (read && sent && typeof read === 'object' && typeof sent === 'object') {
    return Object.entries(read)
      .filter(([key]) => !isRelayKey(key))
      .flatMap(([key, value]) =>
        differences(value, (sent as Record<string, unknown>)[key], `${at}.${key}`),
      );
  }
  return Object.is(read, sent) ? [] : [`${at}: read ${String(read)}, sent ${String(sent)}`];
}

const consoleError = vi.spyOn(console, 'error');
const consoleWarn = vi.spyOn(console, 'warn');

beforeEach(() => {
  count = 0;
  consoleError.mockClear();
  consoleWarn.mockClear();
});

describe('every mutation of the app', () => {
  it('is found', () => {
    expect(mutations.length).toBeGreaterThan(150);
  });

  it.each(mutations)('%s reads back what the server sent', async file => {
    const node = (await artifacts[`../__generated__/${file}`]!()).default;
    const text = node.params.text!;

    for (let turn = 0, turns = 1; turn < turns; turn += 1) {
      const sent = answer(text, turn);
      turns = sent.turns;
      current.environment = createTestEnvironment(() => ({ data: sent.data }));

      const result = await mutate(node as unknown as MutationNode<MutationParameters>, {});

      expect(result.error).toBeUndefined();
      expect(differences(result.data, sent.data)).toEqual([]);
    }

    // Relay warns of a record filed under two types, a field missing from an answer, and the like.
    expect(consoleError.mock.calls).toEqual([]);
    expect(consoleWarn.mock.calls).toEqual([]);
  });
});
