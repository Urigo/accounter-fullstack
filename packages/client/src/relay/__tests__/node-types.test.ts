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

  it('files an object by its place when its id is the same in every parent', () => {
    // A row of a dynamic report is known by its account, in the draft and in each saved baseline;
    // an asset has the same id in every year's depreciation report.
    expect(getDataID({ id: 'account-1' }, 'DynamicReportNode')).toBeUndefined();
    expect(getDataID({ id: 'asset-1' }, 'DepreciationReportRecord')).toBeUndefined();
    // A security held at a year's end has its own id in every year, with other units and prices.
    expect(getDataID({ id: 'security-1' }, 'SecurityYearEndHolding')).toBeUndefined();
    expect(getDataID({ id: 'security-1' }, 'SecuritiesFairValueMissingPrice')).toBeUndefined();
    // An account the annual audit lists has its own id in every year's check, with other balances.
    expect(getDataID({ id: 'account-1' }, 'AnnualAuditSortCodeEntity')).toBeUndefined();
    expect(getDataID({ id: 'account-1' }, 'AnnualAuditIrsCodeEntity')).toBeUndefined();
    // A traveller is known by the person, on every trip they went on.
    expect(getDataID({ id: 'person-1' }, 'BusinessTripAttendee')).toBeUndefined();
    expect(getDataID({ id: 'person-1' }, 'BusinessTripAttendeeStay')).toBeUndefined();
  });
});
