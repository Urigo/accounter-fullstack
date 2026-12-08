/**
 * `yarn local:tenant`: create a tenant in a LOCAL database, ready to receive a scrape, and print
 * how to run the server and the client as its owner with dev auth. See `USAGE` in
 * `./local-tenant-options.ts`.
 *
 * Safety: the connection is resolved from this command's environment (defaulting to the docker
 * compose database) and refused unless its host is local, with no override, BEFORE any module
 * that loads `.env` is imported. `seedAdminCore` comes from the server's test helpers, which load
 * the repo `.env` as a side effect of being imported; `./local-tenant-db.ts` imports them
 * dynamically, after the check, and the `pg` client is built from the already-resolved
 * connection, so nothing that file says can change which database this writes to.
 *
 * The database work (what it writes, and why it is idempotent) is in `./local-tenant-db.ts`.
 */
import pg from 'pg';
import { assertMigrated, createTenant, type TenantResult } from './local-tenant-db.js';
import {
  API_KEY_NAME,
  LOCAL_TENANT_COMMAND,
  parseLocalTenantArgs,
  resolveLocalConnection,
  rotateApiKeyCommand,
  rotateOwnerCommand,
  startCommands,
  USAGE,
  type LocalConnection,
} from './local-tenant-options.js';

function report(result: TenantResult, connection: LocalConnection): void {
  const commands = startCommands(connection, result.ownerUserId);
  const lines = [
    '',
    result.created
      ? `✅ Created local tenant "${result.businessName}"`
      : `ℹ️  Local tenant "${result.businessName}" already exists; nothing was duplicated`,
    `   Database:       ${connection.user}@${connection.host}:${connection.port}/${connection.db}`,
    `   Business id:    ${result.businessId}`,
    `   Owner user id:  ${result.ownerUserId}  (role business_owner, no Auth0 user)`,
    `   API key id:     ${result.apiKey.id}  (role scraper, "${API_KEY_NAME}")`,
  ];
  if (result.replacedOwnerUserId) {
    lines.push(
      `   Replaced owner user id ${result.replacedOwnerUserId}; it no longer authenticates.`,
      '   Update DEV_AUTH_USER_ID (packages/client/.env) and MCP_LOCAL_DEV_AUTH_USER_ID wherever',
      '   they hold it. The tenant and its data are unchanged.',
    );
  }
  if (result.ownerUserIdIsPredictable) {
    lines.push(
      '',
      '⚠️  This owner was created by an earlier version of this command, whose owner ids derive',
      '   from the business name: anyone with the repo can compute this one, and under dev auth',
      '   the id is all a request needs. Give it a random id, keeping the tenant and its data:',
      `   ${rotateOwnerCommand(result.businessName)}`,
    );
  }
  if (result.revokedKeys > 0) {
    lines.push(`   Revoked ${result.revokedKeys} earlier local scraper key(s).`);
  }
  if (result.apiKey.plaintext) {
    lines.push(
      '',
      '🔑 Scraper API key. It is shown this once and only its hash is stored:',
      '',
      `   ${result.apiKey.plaintext}`,
      '',
      '   Send it as the X-API-Key header (the scraper app takes it as its API key).',
    );
  } else {
    lines.push(
      '',
      `🔑 An active scraper key already exists (created ${result.apiKey.createdAt.toISOString()}).`,
      '   Its value was printed when it was created and cannot be shown again.',
      `   To get a new one: ${rotateApiKeyCommand(result.businessName)}`,
    );
  }
  lines.push(
    '',
    'Run the server and the client as this owner, with dev auth:',
    '',
    `  ${commands.build}`,
    `  ${commands.server}`,
    `  ${commands.client}`,
    '',
    'The prefix pins the server to this database; its other settings (CREDENTIALS_ENCRYPTION_KEY',
    'among them) still come from the repo .env, as listed in packages/server/.env.template.',
    '',
    `Other GraphQL clients authenticate with the header  ${commands.devAuthHeader}`,
    '(honoured only by a server started with ALLOW_DEV_AUTH=1).',
    '',
  );
  console.log(lines.join('\n'));
}

async function main(): Promise<void> {
  const args = parseLocalTenantArgs(process.argv.slice(2));
  if (args.help) {
    console.log(USAGE);
    return;
  }

  // Before anything connects or loads .env.
  const connection = resolveLocalConnection(process.env);

  const client = new pg.Client({
    host: connection.host,
    port: connection.port,
    database: connection.db,
    user: connection.user,
    password: connection.password,
    ssl: connection.ssl,
  });
  await client.connect();
  try {
    await assertMigrated(client);
    const result = await createTenant(client, args);
    if (args.json) {
      console.log(JSON.stringify(result));
    } else {
      report(result, connection);
    }
  } finally {
    await client.end();
  }
}

main().catch((error: unknown) => {
  console.error(`❌ ${LOCAL_TENANT_COMMAND} failed:\n${(error as Error).message ?? error}`);
  process.exit(1);
});
