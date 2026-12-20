import { existsSync } from 'node:fs';
// Script to test out MAX scraping. Run with:
// tsx packages/modern-poalim-scraper/src/test/scrape-max.ts
import { init } from '../index.js';

// Either file may be missing; neither overrides a variable that is already set, so the first wins.
for (const file of ['.env', '../../.env']) {
  if (existsSync(file)) process.loadEnvFile(file);
}

async function main() {
  if (!process.env['MAX_USERNAME'] || !process.env['MAX_PASSWORD'])
    throw new Error('MAX_USERNAME and MAX_PASSWORD must be set');

  const { max, close } = await init({ headless: true });

  try {
    const scraper = await max({
      username: process.env['MAX_USERNAME'],
      password: process.env['MAX_PASSWORD'],
    });

    const transactions = await scraper.getTransactions();

    console.log(transactions);
  } catch (error) {
    console.error(error);
  } finally {
    console.debug('closing');
    await close();
    console.debug('done');
  }
}

main().catch(console.error);
