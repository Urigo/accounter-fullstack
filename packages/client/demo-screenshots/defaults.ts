/**
 * Where the screenshots run, unless the `E2E_*` variables say otherwise. Imported before
 * `../e2e/env.js`, which reads them.
 *
 * A database and ports of its own: the screenshots can then be taken while the browser tests or a
 * dev server run, and never replace the browser tests' database.
 */
process.env.E2E_POSTGRES_DB ||= 'accounter_screenshots_e2e';
process.env.E2E_SERVER_PORT ||= '4090';
process.env.E2E_CLIENT_PORT ||= '4193';
