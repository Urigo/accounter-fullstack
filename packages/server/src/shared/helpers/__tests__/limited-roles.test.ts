import { existsSync, readFileSync } from 'node:fs';
import { buildSchema, type GraphQLSchema } from 'graphql';
import { describe, expect, it } from 'vitest';
import {
  closedFieldMessage,
  coordinatesOpenToLimitedRoles,
  isEmployeeRole,
} from '../limited-roles.js';

const SCHEMA_FILE = new URL('../../../../../../schema.graphql', import.meta.url);

describe('the employee role', () => {
  it('is only the role with that name', () => {
    expect(isEmployeeRole('employee')).toBe(true);
    for (const role of ['business_owner', 'accountant', 'demo_viewer', '', null, undefined]) {
      expect(isEmployeeRole(role)).toBe(false);
    }
  });
});

describe('a role that opens only a part of a business', () => {
  it('is refused a field nobody listed, such as a new one', () => {
    expect(closedFieldMessage('employee', 'Query.myPayroll')).toBeNull();
    for (const coordinate of ['Query.allCharges', 'Query.somethingNew', 'Mutation.myPayroll']) {
      expect(closedFieldMessage('employee', coordinate)).toContain('your own payroll');
    }
  });

  it('is the key of the bank feed, which opens only the fields that name it', () => {
    for (const coordinate of ['Query.allCharges', 'Query.userContext', 'Query.myPayroll']) {
      expect(closedFieldMessage('netsuite_bank_feed', coordinate)).toContain('only reads');
    }
  });

  it('is none of the roles that keep the books', () => {
    for (const role of ['business_owner', 'accountant', 'scraper', 'demo_viewer']) {
      expect(closedFieldMessage(role, 'Query.allCharges')).toBeNull();
    }
  });

  // `yarn generate` writes the schema; a fresh checkout has none.
  it.skipIf(!existsSync(SCHEMA_FILE))('is listed only for fields the schema has', () => {
    const schema: GraphQLSchema = buildSchema(readFileSync(SCHEMA_FILE, 'utf8'), {
      assumeValid: true,
    });
    const missing = coordinatesOpenToLimitedRoles().filter(coordinate => {
      const [typeName, fieldName] = coordinate.split('.');
      const type = typeName === 'Query' ? schema.getQueryType() : schema.getMutationType();
      return !type?.getFields()[fieldName!];
    });
    expect(missing).toEqual([]);
  });
});
