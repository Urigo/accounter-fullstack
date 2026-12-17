import { readFileSync } from 'node:fs';
import path from 'node:path';
import { buildSchema, isObjectType } from 'graphql';
import { describe, expect, it } from 'vitest';
import { getDataID } from '../environment.js';
import { NODE_TYPES } from '../node-types.js';

const schema = buildSchema(
  readFileSync(path.join(import.meta.dirname, '../../../../../schema.graphql'), 'utf8'),
);

describe('the store keys', () => {
  it('lists every type that implements Node, and nothing else', () => {
    const node = schema.getType('Node');
    const implementing = Object.values(schema.getTypeMap())
      .filter(type => isObjectType(type) && type.getInterfaces().some(each => each === node))
      .map(type => type.name)
      .sort();
    expect([...NODE_TYPES].sort()).toEqual(implementing);
  });

  it('files a Node under its id, and any other object under its type and id', () => {
    expect(getDataID({ id: 'b-1' }, 'LtdFinancialEntity')).toBe('b-1');
    expect(getDataID({ id: 'b-1' }, 'Client')).toBe('Client:b-1');
    expect(getDataID({ id: 'b-1' }, 'AdminBusiness')).toBe('AdminBusiness:b-1');
    expect(getDataID({ name: 'no id' }, 'Client')).toBeUndefined();
  });
});
