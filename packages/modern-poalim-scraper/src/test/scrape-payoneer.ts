// Script to try the Payoneer scraper against the real site. Run with:
//   yarn workspace @accounter/modern-poalim-scraper test:payoneer
//
// A browser window opens on Payoneer's sign-in. With PAYONEER_USERNAME + PAYONEER_PASSWORD the
// two are filled in; without them, sign in by hand. Either way, enter the verification code
// Payoneer asks for in that window.
//
// PAYONEER_OUTPUT_DIR  write every response as JSON into this folder. Without it only counts
//                      and validation results are printed — never account data.
// PAYONEER_MONTHS      how many months back to read (default 12).
// PAYONEER_PROFILE_DIR keep the browser profile in this folder between runs, so Payoneer can
//                      recognise the device next time. It holds session cookies: keep it private.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { subMonths } from 'date-fns';
import { payoneer, toPayoneerDay, type PayoneerResult } from '../scrapers/payoneer/index.js';

// Either file may be missing; neither overrides a variable that is already set, so the first wins.
for (const file of ['.env', '../../.env']) {
  if (existsSync(file)) process.loadEnvFile(file);
}

const outputDir = process.env['PAYONEER_OUTPUT_DIR'];
const months = Number(process.env['PAYONEER_MONTHS'] ?? 12);

let failures = 0;

function report<T>(name: string, result: PayoneerResult<T>, describe: (data: T) => string): T {
  if (outputDir) {
    writeFileSync(join(outputDir, `${name}.json`), JSON.stringify(result.data, null, 2));
  }
  const verdict = result.isValid === null ? 'unchecked' : result.isValid ? 'valid' : 'INVALID';
  console.log(`${name}: ${verdict} — ${describe(result.data)}`);
  if (result.isValid === false) {
    failures++;
    // Paths and messages only: an issue's `input` could be account data.
    for (const line of new Set(
      (result.errors ?? []).map(
        issue =>
          `  ${issue.path.map(part => (typeof part === 'number' ? '[]' : String(part))).join('.')}: ${issue.message}`,
      ),
    )) {
      console.log(line);
    }
  }
  return result.data;
}

async function main() {
  if (outputDir) mkdirSync(outputDir, { recursive: true });

  const username = process.env['PAYONEER_USERNAME'];
  const password = process.env['PAYONEER_PASSWORD'];
  const profileDir = process.env['PAYONEER_PROFILE_DIR'];
  const scraper = await payoneer(
    username && password ? { username, password } : undefined,
    profileDir ? { userDataDir: profileDir } : {},
  );

  try {
    const now = new Date();
    const range = { fromDate: toPayoneerDay(subMonths(now, months)), toDate: toPayoneerDay(now) };
    const items = report(
      'activity',
      await scraper.getActivity(range),
      data => `${data.length} items`,
    );
    const texts = report(
      'texts',
      await scraper.getTexts(),
      data => `${Object.keys(data).length} texts`,
    );

    const types = new Map<number, number>();
    for (const [index, item] of items.entries()) {
      types.set(item.TypeId, (types.get(item.TypeId) ?? 0) + 1);
      report(`details-${index}`, await scraper.getItemDetails(item), data =>
        data.activityMainData.IsFinal ? 'final' : 'not final',
      );
      if (outputDir) {
        writeFileSync(
          join(outputDir, `description-${index}.txt`),
          scraper.describeActivity(item, texts),
        );
      }
    }
    console.log(
      `activity types: ${[...types].map(([type, count]) => `${type} ×${count}`).join(', ') || 'none'}`,
    );
  } finally {
    await scraper.close();
  }

  if (failures > 0) {
    console.log(`${failures} response(s) did not match the schema`);
    process.exitCode = 1;
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
