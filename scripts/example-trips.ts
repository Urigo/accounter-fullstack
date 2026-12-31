/**
 * `yarn example:trips`: fill an empty business with made-up business trips and employee expenses,
 * through the API. See `USAGE` in `./example-trips-options.ts`; the examples themselves are in
 * `packages/server/src/demo-fixtures/example-trips/`.
 */
import { addExampleTrips } from '../packages/server/src/demo-fixtures/example-trips/add-example-trips.js';
import { todayTimelessDate } from '../packages/server/src/shared/helpers/tenant-timezone.js';
import { credentials, httpSender, parseExampleTripsArgs, USAGE } from './example-trips-options.js';

async function main() {
  const args = parseExampleTripsArgs(process.argv.slice(2));
  if (args.help) {
    console.log(USAGE);
    return;
  }
  const { trips, expenses } = await addExampleTrips({
    send: httpSender(args.url, credentials(args, process.env)),
    businessId: args.business,
    today: todayTimelessDate(),
    withReceipts: args.withReceipts,
    log: line => console.log(line),
  });
  console.log(`Done: ${trips.length} trips and ${expenses} expenses.`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
