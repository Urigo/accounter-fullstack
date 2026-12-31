import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildSchema, isInputObjectType, isObjectType, Kind, type DocumentNode } from 'graphql';
import { beforeAll, describe, expect, it } from 'vitest';
import type { AgentSupport } from '@accounter/yoga-plugin-agent-api';
import payrollRuns from '../../modules/payroll/typeDefs/payroll-runs.graphql.js';
import salaryReimbursements from '../../modules/payroll/typeDefs/salary-reimbursements.graphql.js';
import selfService from '../../modules/payroll/typeDefs/self-service.graphql.js';
import workers from '../../modules/payroll/typeDefs/workers.graphql.js';
import employees from '../../modules/salaries/typeDefs/employees.graphql.js';
import funds from '../../modules/salaries/typeDefs/funds.graphql.js';
import salaries from '../../modules/salaries/typeDefs/salaries.graphql.js';
import { createAccounterAgentSupport } from '../../plugins/agent-plugins.js';
import { hasSchema, needsSchema } from '../catalog/__tests__/catalog-search.js';
import { FIELDS_CLOSED_TO_AGENTS } from '../closed-fields.js';

const SCHEMA_PATH = fileURLToPath(new URL('../../../../../schema.graphql', import.meta.url));

/** The fields that type definitions give their object types, as `Worker.name`. */
const fieldsDeclaredIn = (typeDefs: DocumentNode[]): string[] =>
  typeDefs
    .flatMap(({ definitions }) => definitions)
    .flatMap(definition =>
      (definition.kind === Kind.OBJECT_TYPE_DEFINITION ||
        definition.kind === Kind.OBJECT_TYPE_EXTENSION) &&
      !['Query', 'Mutation'].includes(definition.name.value)
        ? (definition.fields ?? []).map(field => `${definition.name.value}.${field.name.value}`)
        : [],
    );

describe('the fields closed to agents', () => {
  it('are every note and comment that a payroll record holds', () => {
    const notes = fieldsDeclaredIn([
      workers,
      payrollRuns,
      selfService,
      salaryReimbursements,
      employees,
      funds,
      salaries,
    ]).filter(coordinate => /\.\w*(note|comment|remark)/i.test(coordinate));

    // Add a new one to the set: people write it, and queries that are open lead to most of these.
    expect(notes).toContain('Worker.notes');
    expect(notes.filter(coordinate => !FIELDS_CLOSED_TO_AGENTS.has(coordinate))).toEqual([]);
  });
});

describe.skipIf(!hasSchema)(needsSchema('schema search'), () => {
  let support: AgentSupport;
  beforeAll(() => {
    support = createAccounterAgentSupport(
      buildSchema(readFileSync(SCHEMA_PATH, 'utf8'), { assumeValid: true }),
    );
  });

  const fieldsShown = (sdl: string | null, typeName: string): string[] => {
    const type = sdl ? buildSchema(sdl, { assumeValidSDL: true }).getType(typeName) : undefined;
    return isObjectType(type) || isInputObjectType(type) ? Object.keys(type.getFields()) : [];
  };

  it.each([...FIELDS_CLOSED_TO_AGENTS])('does not offer %s, which is closed to agents', field => {
    const [typeName, fieldName] = field.split('.') as [string, string];
    const { sdl, unknown } = support.search({
      intents: [`${fieldName} of ${typeName}`],
      coordinates: [field, typeName],
    });

    expect(unknown).toContain(field);
    expect(fieldsShown(sdl, typeName)).not.toContain(fieldName);
  });

  it('offers the rest of the record, and the input that writes a note', () => {
    const { sdl } = support.search({ coordinates: ['Worker', 'UpdateWorkerInput'] });

    expect(fieldsShown(sdl, 'Worker')).toEqual(expect.arrayContaining(['name', 'startDate']));
    expect(fieldsShown(sdl, 'UpdateWorkerInput')).toContain('notes');
  });
});
