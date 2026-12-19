import { existsSync } from 'node:fs';
import { vatScraper } from '../index.js';

// Either file may be missing; neither overrides a variable that is already set, so the first wins.
for (const file of ['.env', '../../.env']) {
  if (existsSync(file)) process.loadEnvFile(file);
}

const testRun = async () => {
  vatScraper(undefined, { years: [[2020, [5]]], visibleBrowser: true });
};

testRun().catch(e => {
  console.error(e);
  process.exit(1);
});
