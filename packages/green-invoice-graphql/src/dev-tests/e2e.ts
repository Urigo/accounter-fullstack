import { existsSync } from 'node:fs';
import { init } from '../index.js';

// Either file may be missing; neither overrides a variable that is already set, so the first wins.
for (const file of ['.env', '../../.env']) {
  if (existsSync(file)) process.loadEnvFile(file);
}

const testRun = async () => {
  const id = process.env['GREEN_INVOICE_ID'] as string;
  const secret = process.env['GREEN_INVOICE_SECRET'] as string;
  const app = await init(id, secret);

  /* search drafts */
  const data = await app.sdk.searchExpenseDrafts_query();
  if (!data.searchExpenseDrafts) {
    throw new Error('no response data');
  }
  if (!('page' in data.searchExpenseDrafts)) {
    throw new Error(`Got error response: ${data.searchExpenseDrafts.errorMessage ?? undefined}`);
  }
  console.log(
    `Successfully searched, found ${data.searchExpenseDrafts.items?.length ?? 0} expenses.`,
  );
};

testRun().catch(e => {
  console.error(e);
  process.exit(1);
});
