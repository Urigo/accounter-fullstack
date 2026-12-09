import { createRequire } from 'node:module';
import { createYoga } from 'graphql-yoga';
import type { PoolClient } from 'pg';
import { useSchema } from '@envelop/core';
import { useGraphQLModules } from '@envelop/graphql-modules';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeUUID } from '../demo-fixtures/helpers/deterministic-uuid.js';
import { env } from '../environment.js';
import { createGraphQLApp } from '../modules-app.js';
import type { DBProvider } from '../modules/app-providers/db.provider.js';
import { withTenantContext } from '../modules/email-ingestion/helpers/email-ingestion-tenant-context.helper.js';
import { EmailIngestionControlProvider } from '../modules/email-ingestion/providers/email-ingestion-control.provider.js';
import { EmailIngestionIngestProvider } from '../modules/email-ingestion/providers/email-ingestion-ingest.provider.js';
import { dbCleanupPlugin } from '../plugins/db-cleanup-plugin.js';
import { DocumentType } from '../shared/enums.js';
import { TestDatabase } from './helpers/db-setup.js';
import { dropRlsRole, ensureRlsRole, runAsRlsRole } from './helpers/rls-role.js';
import { qualifyTable } from './helpers/test-db-config.js';

/**
 * Email-sender tagging rules end to end: the GraphQL API through the real application
 * (`createGraphQLApp`) with dev-bypass identities, the control step resolving a sender's
 * tags and binding them to the grant, the ingest step tagging the new charge, tenant
 * isolation and the table's RLS policy under a non-superuser role.
 */

// See timeless-dates.integration.test.ts: keep graphql in one (CommonJS) realm with graphql-modules
vi.mock('graphql', () => createRequire(import.meta.url)('graphql'));

const unbuiltPackageStub = vi.hoisted(
  () => () =>
    new Proxy(
      {},
      {
        has: () => true,
        get: (_, key) =>
          key === 'then'
            ? undefined
            : () => {
                throw new Error(`${String(key)} is stubbed in the sender tag rules test`);
              },
      },
    ),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);

const OWNER_ID = makeUUID('business', 'sender-tag-rules-owner');
const USER_ID = makeUUID('user', 'sender-tag-rules-user');
/** A second tenant that must not see, change or use the first one's rules and tags */
const OTHER_OWNER_ID = makeUUID('business', 'sender-tag-rules-other-owner');
const OTHER_USER_ID = makeUUID('user', 'sender-tag-rules-other-user');

const PERSON_A_TAG_ID = makeUUID('tag', 'sender-tag-rules-person-a');
const PERSON_B_TAG_ID = makeUUID('tag', 'sender-tag-rules-person-b');
const OTHER_TENANT_TAG_ID = makeUUID('tag', 'sender-tag-rules-other-tenant');

const RULE_FIELDS = /* GraphQL */ `
  id
  ownerId
  senderEmail
  isActive
  tag {
    id
    name
  }
`;

const LIST = /* GraphQL */ `
  query SenderTagRules($businessId: UUID) {
    emailIngestionSenderTagRules(businessId: $businessId) { ${RULE_FIELDS} }
  }
`;
const CREATE = /* GraphQL */ `
  mutation CreateSenderTagRule($input: CreateEmailIngestionSenderTagRuleInput!) {
    createEmailIngestionSenderTagRule(input: $input) {
      __typename
      ... on EmailIngestionSenderTagRule { ${RULE_FIELDS} }
      ... on CommonError { message }
    }
  }
`;
const SET_ACTIVE = /* GraphQL */ `
  mutation SetSenderTagRuleActive($id: UUID!, $isActive: Boolean!) {
    setEmailIngestionSenderTagRuleActive(id: $id, isActive: $isActive) {
      __typename
      ... on EmailIngestionSenderTagRule { ${RULE_FIELDS} }
      ... on CommonError { message }
    }
  }
`;
const DELETE = /* GraphQL */ `
  mutation DeleteSenderTagRule($id: UUID!) {
    deleteEmailIngestionSenderTagRule(id: $id)
  }
`;

type Rule = {
  id: string;
  ownerId: string;
  senderEmail: string;
  isActive: boolean;
  tag: { id: string; name: string };
};
type RuleResult = ({ __typename: 'EmailIngestionSenderTagRule' } & Rule) | {
  __typename: 'CommonError';
  message: string;
};

type GraphQLResponse<T> = {
  data?: T | null;
  errors?: Array<{ message: string; extensions?: { code?: string } }>;
};

type App = { fetch: (url: string, init: RequestInit) => Response | Promise<Response> };

let db: TestDatabase;
let yoga: App;
let otherYoga: App;

async function execute<T>(
  query: string,
  variables: Record<string, unknown> = {},
  app: App = yoga,
): Promise<T> {
  const response = await app.fetch('http://localhost/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  const json = (await response.json()) as GraphQLResponse<T>;
  expect(json.errors).toBeUndefined();
  return json.data!;
}

const createRule = (senderEmail: string, tagId: string, businessId = OWNER_ID, app = yoga) =>
  execute<{ createEmailIngestionSenderTagRule: RuleResult }>(
    CREATE,
    { input: { senderEmail, tagId, businessId } },
    app,
  ).then(data => data.createEmailIngestionSenderTagRule);

const createdRule = async (senderEmail: string, tagId: string) => {
  const result = await createRule(senderEmail, tagId);
  if (result.__typename !== 'EmailIngestionSenderTagRule') {
    throw new Error(`expected a rule, got: ${result.message}`);
  }
  return result;
};

const listRules = (app = yoga) =>
  execute<{ emailIngestionSenderTagRules: Rule[] }>(LIST, {}, app).then(
    data => data.emailIngestionSenderTagRules,
  );

async function withSuperuserClient<T>(
  fn: (client: PoolClient) => Promise<T>,
  businessId = OWNER_ID,
): Promise<T> {
  const client = await db.getPool().connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.current_business_id', $1, true)", [businessId]);
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function ensureBusiness(client: PoolClient, id: string, name: string) {
  await client.query(
    `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id)
     VALUES ($1, $2, 'business', NULL) ON CONFLICT (id) DO NOTHING`,
    [id, name],
  );
  await client.query(
    `INSERT INTO ${qualifyTable('businesses')} (id, country, owner_id)
     VALUES ($1, 'ISR', $1) ON CONFLICT (id) DO NOTHING`,
    [id],
  );
  await client.query(`UPDATE ${qualifyTable('financial_entities')} SET owner_id = $1 WHERE id = $1`, [
    id,
  ]);
  await client.query(
    `INSERT INTO ${qualifyTable('businesses_admin')} (id, owner_id) VALUES ($1, $1)
     ON CONFLICT DO NOTHING`,
    [id],
  );
}

async function ensureTag(client: PoolClient, id: string, name: string, ownerId: string) {
  await client.query(
    `INSERT INTO ${qualifyTable('tags')} (id, name, owner_id) VALUES ($1, $2, $3)
     ON CONFLICT (id) DO NOTHING`,
    [id, name, ownerId],
  );
}

/** Charges the tests' ingest step created, with their tag ids. */
async function ingestedChargeTags(): Promise<string[][]> {
  return withSuperuserClient(async client => {
    const res = await client.query<{ tag_ids: string[] | null }>(
      `SELECT array_remove(array_agg(ct.tag_id ORDER BY ct.tag_id), NULL) AS tag_ids
         FROM ${qualifyTable('charges')} c
         LEFT JOIN ${qualifyTable('charge_tags')} ct ON ct.charge_id = c.id
        WHERE c.owner_id = $1
          AND c.user_description LIKE 'Email documents: sender-tag-rules%'
        GROUP BY c.id`,
      [OWNER_ID],
    );
    return res.rows.map(row => row.tag_ids ?? []);
  });
}

async function removeTestRows() {
  await withSuperuserClient(async client => {
    const owners = [OWNER_ID, OTHER_OWNER_ID];
    await client.query(
      `DELETE FROM ${qualifyTable('email_ingestion_sender_tag_rules')} WHERE owner_id = ANY($1)`,
      [owners],
    );
    await client.query(
      `DELETE FROM ${qualifyTable('email_ingestion_grants')} WHERE owner_id = ANY($1)`,
      [owners],
    );
    const charges = `SELECT id FROM ${qualifyTable('charges')}
       WHERE owner_id = ANY($1) AND user_description LIKE 'Email documents: sender-tag-rules%'`;
    await client.query(
      `DELETE FROM ${qualifyTable('charge_tags')} WHERE charge_id IN (${charges})`,
      [owners],
    );
    await client.query(
      `DELETE FROM ${qualifyTable('documents')} WHERE charge_id IN (${charges})`,
      [owners],
    );
    await client.query(`DELETE FROM ${qualifyTable('charges')} WHERE id IN (${charges})`, [
      owners,
    ]);
  });
}

beforeAll(async () => {
  db = new TestDatabase();
  await db.connect();
  await db.ensureLatestSchema();
  await ensureRlsRole(db.getPool(), {
    grants: [
      {
        table: 'email_ingestion_sender_tag_rules',
        privileges: 'SELECT, INSERT, UPDATE, DELETE',
      },
    ],
  });

  await withSuperuserClient(async client => {
    await ensureBusiness(client, OWNER_ID, 'Sender tag rules owner');
    await ensureBusiness(client, OTHER_OWNER_ID, 'Sender tag rules other owner');
    for (const [userId, businessId] of [
      [USER_ID, OWNER_ID],
      [OTHER_USER_ID, OTHER_OWNER_ID],
    ]) {
      await client.query(
        `INSERT INTO ${qualifyTable('business_users')} (user_id, business_id, role_id)
         VALUES ($1, $2, 'business_owner') ON CONFLICT DO NOTHING`,
        [userId, businessId],
      );
    }
    await ensureTag(client, PERSON_A_TAG_ID, 'Person A', OWNER_ID);
    await ensureTag(client, PERSON_B_TAG_ID, 'Person B', OWNER_ID);
  });
  await withSuperuserClient(
    client => ensureTag(client, OTHER_TENANT_TAG_ID, 'Someone else', OTHER_OWNER_ID),
    OTHER_OWNER_ID,
  );

  const pool = db.getPool();
  const { application, transformedSchema } = await createGraphQLApp(env, pool);
  const yogaFor = (userId: string) =>
    createYoga({
      maskedErrors: false,
      logging: false,
      plugins: [dbCleanupPlugin(), useGraphQLModules(application), useSchema(transformedSchema)],
      context: () => ({ env, pool, rawAuth: { authType: 'devBypass', token: userId } }),
    });
  yoga = yogaFor(USER_ID);
  otherYoga = yogaFor(OTHER_USER_ID);
});

beforeEach(removeTestRows);

afterAll(async () => {
  if (!db) {
    return;
  }
  await removeTestRows();
  await withSuperuserClient(async client => {
    await client.query(`DELETE FROM ${qualifyTable('tags')} WHERE id = ANY($1)`, [
      [PERSON_A_TAG_ID, PERSON_B_TAG_ID, OTHER_TENANT_TAG_ID],
    ]);
    await client.query(`DELETE FROM ${qualifyTable('business_users')} WHERE user_id = ANY($1)`, [
      [USER_ID, OTHER_USER_ID],
    ]);
    const ids = [OWNER_ID, OTHER_OWNER_ID];
    await client.query(`DELETE FROM ${qualifyTable('businesses_admin')} WHERE id = ANY($1)`, [ids]);
    await client.query(
      `UPDATE ${qualifyTable('financial_entities')} SET owner_id = NULL WHERE id = ANY($1)`,
      [ids],
    );
    await client.query(`DELETE FROM ${qualifyTable('businesses')} WHERE id = ANY($1)`, [ids]);
    await client.query(`DELETE FROM ${qualifyTable('financial_entities')} WHERE id = ANY($1)`, [
      ids,
    ]);
  });
  await dropRlsRole(db.getPool());
});

describe('email sender tag rules', () => {
  describe('GraphQL API', () => {
    it('creates a rule with the sender normalized and lists it with its tag', async () => {
      const rule = await createdRule(' Person_A+invoices@Gmail.com ', PERSON_A_TAG_ID);
      expect(rule).toMatchObject({
        ownerId: OWNER_ID,
        senderEmail: 'person_a@gmail.com',
        isActive: true,
        tag: { id: PERSON_A_TAG_ID, name: 'Person A' },
      });
      expect(await listRules()).toEqual([
        {
          id: rule.id,
          ownerId: rule.ownerId,
          senderEmail: rule.senderEmail,
          isActive: rule.isActive,
          tag: rule.tag,
        },
      ]);
    });

    it('rejects an address that is not an email, a duplicate rule and a foreign tag', async () => {
      expect(await createRule('Person A', PERSON_A_TAG_ID)).toMatchObject({
        __typename: 'CommonError',
        message: expect.stringContaining('not an email address'),
      });

      await createdRule('person_a@gmail.com', PERSON_A_TAG_ID);
      expect(await createRule('PERSON_A@gmail.com', PERSON_A_TAG_ID)).toMatchObject({
        __typename: 'CommonError',
        message: expect.stringContaining('already tags mail from person_a@gmail.com'),
      });

      expect(await createRule('person_a@gmail.com', OTHER_TENANT_TAG_ID)).toMatchObject({
        __typename: 'CommonError',
        message: 'Tag not found',
      });
    });

    it('turns a rule off and on, and deletes it', async () => {
      const rule = await createdRule('person_b@gmail.com', PERSON_B_TAG_ID);

      const off = await execute<{ setEmailIngestionSenderTagRuleActive: RuleResult }>(SET_ACTIVE, {
        id: rule.id,
        isActive: false,
      });
      expect(off.setEmailIngestionSenderTagRuleActive).toMatchObject({ isActive: false });

      const deleted = await execute<{ deleteEmailIngestionSenderTagRule: boolean }>(DELETE, {
        id: rule.id,
      });
      expect(deleted.deleteEmailIngestionSenderTagRule).toBe(true);
      expect(await listRules()).toEqual([]);
    });

    it("keeps another tenant from seeing, changing or deleting a tenant's rules", async () => {
      const rule = await createdRule('person_a@gmail.com', PERSON_A_TAG_ID);

      expect(await listRules(otherYoga)).toEqual([]);
      const off = await execute<{ setEmailIngestionSenderTagRuleActive: RuleResult }>(
        SET_ACTIVE,
        { id: rule.id, isActive: false },
        otherYoga,
      );
      expect(off.setEmailIngestionSenderTagRuleActive).toMatchObject({
        __typename: 'CommonError',
      });
      const deleted = await execute<{ deleteEmailIngestionSenderTagRule: boolean }>(
        DELETE,
        { id: rule.id },
        otherYoga,
      );
      expect(deleted.deleteEmailIngestionSenderTagRule).toBe(false);

      expect(await listRules()).toMatchObject([{ id: rule.id, isActive: true }]);
    });

    it("deletes a tag's rules with the tag", async () => {
      const tagId = makeUUID('tag', 'sender-tag-rules-short-lived');
      await withSuperuserClient(client => ensureTag(client, tagId, 'Short lived', OWNER_ID));
      await createdRule('person_a@gmail.com', tagId);

      await withSuperuserClient(client =>
        client.query(`DELETE FROM ${qualifyTable('tags')} WHERE id = $1`, [tagId]),
      );
      expect(await listRules()).toEqual([]);
    });
  });

  describe('ingestion', () => {
    const makeControl = () =>
      new EmailIngestionControlProvider({ pool: db.getPool() } as unknown as DBProvider);

    it("resolves the tags of the tenant's active rules for the live From", async () => {
      const control = makeControl();
      await createdRule('person_a@gmail.com', PERSON_A_TAG_ID);
      await createdRule('person_a@gmail.com', PERSON_B_TAG_ID);
      const inactive = await createdRule('person_b@gmail.com', PERSON_B_TAG_ID);
      await execute(SET_ACTIVE, { id: inactive.id, isActive: false });

      expect(
        (await control.getSenderTagIds(OWNER_ID, 'Person A <Person_A+x@Gmail.com>')).sort(),
      ).toEqual([PERSON_A_TAG_ID, PERSON_B_TAG_ID].sort());
      expect(await control.getSenderTagIds(OWNER_ID, 'person_b@gmail.com')).toEqual([]);
      expect(await control.getSenderTagIds(OWNER_ID, 'vendor@acme.example')).toEqual([]);
      expect(await control.getSenderTagIds(OWNER_ID, undefined)).toEqual([]);
      // The rules are the first tenant's: the same sender means nothing to another one.
      expect(await control.getSenderTagIds(OTHER_OWNER_ID, 'person_a@gmail.com')).toEqual([]);
    });

    it('binds the tags to the grant and reads them back when the grant is validated', async () => {
      const control = makeControl();
      const grantInput = {
        tenantId: OWNER_ID,
        messageId: 'sender-tag-rules-msg',
        rawMessageHash: 'sender-tag-rules-hash',
      };

      const tagged = await control.issueGrant({
        ...grantInput,
        expiresAt: new Date(Date.now() + 60_000),
        tagIds: [PERSON_A_TAG_ID],
      });
      const taggedResult = await control.validateGrant({ ...grantInput, jti: tagged.jti });
      expect(taggedResult).toMatchObject({ valid: true, grant: { tagIds: [PERSON_A_TAG_ID] } });

      const untagged = await control.issueGrant({
        ...grantInput,
        expiresAt: new Date(Date.now() + 60_000),
      });
      const untaggedResult = await control.validateGrant({ ...grantInput, jti: untagged.jti });
      expect(untaggedResult).toMatchObject({ valid: true, grant: { tagIds: [] } });
    });

    it("tags the ingested charge, never with another tenant's tag", async () => {
      const control = makeControl();
      const ingest = new EmailIngestionIngestProvider(
        { pool: db.getPool() } as unknown as DBProvider,
        control,
        {} as never,
      );
      // The write step of performIngest, after upload/OCR: the parts under test here
      // are its SQL and RLS, not the network-bound preparation.
      const insertPreparedDocuments = (
        ingest as unknown as {
          insertPreparedDocuments: (
            client: PoolClient,
            args: Record<string, unknown>,
          ) => Promise<string>;
        }
      ).insertPreparedDocuments.bind(ingest);

      for (const tagIds of [[PERSON_A_TAG_ID, OTHER_TENANT_TAG_ID], []]) {
        await withTenantContext(db.getPool(), OWNER_ID, client =>
          insertPreparedDocuments(client, {
            tenantId: OWNER_ID,
            messageId: 'msg',
            subject: 'sender-tag-rules',
            sender: 'person_a@gmail.com',
            preparedDocuments: [{ documentType: DocumentType.Unprocessed }],
            tagIds,
          }),
        );
      }

      expect((await ingestedChargeTags()).sort((a, b) => b.length - a.length)).toEqual([
        [PERSON_A_TAG_ID],
        [],
      ]);
    });
  });

  describe('row level security', () => {
    it('shows only the active business scope and rejects foreign writes', async () => {
      await createdRule('person_a@gmail.com', PERSON_A_TAG_ID);

      const client = await db.getPool().connect();
      try {
        await client.query('BEGIN');
        await client.query(
          `SELECT set_config('app.current_business_id', $1, true),
                  set_config('app.current_business_scope', $2, true)`,
          [OTHER_OWNER_ID, `{${OTHER_OWNER_ID}}`],
        );
        const visible = await runAsRlsRole(client, () =>
          client.query(`SELECT owner_id FROM accounter_schema.email_ingestion_sender_tag_rules`),
        );
        expect(visible.rows.filter(row => row.owner_id === OWNER_ID)).toEqual([]);

        const insert = await runAsRlsRole(client, () =>
          client.query(
            `INSERT INTO accounter_schema.email_ingestion_sender_tag_rules (owner_id, sender_email, tag_id)
             VALUES ($1, 'person_b@gmail.com', $2)`,
            [OWNER_ID, PERSON_B_TAG_ID],
          ),
        ).catch(error => error);
        expect((insert as { code?: string }).code).toBe('42501');
      } finally {
        await client.query('ROLLBACK');
        client.release();
      }
    });
  });
});
