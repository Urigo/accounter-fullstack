import { startPagePictures } from './index.js';
import { ADDRESS } from './reach.js';

function setting(name: string, usual: number, least = 1): number {
  const value = Number(process.env[name] || usual);
  if (Number.isInteger(value) && value >= least) return value;
  throw new Error(`${name} must be a whole number from ${least}, not "${process.env[name]}"`);
}

const mustNotReach = process.env['MUST_NOT_REACH']?.trim().split(/\s+/) ?? [];
const noAddress = mustNotReach.find(address => !ADDRESS.test(address));
if (noAddress !== undefined) {
  throw new Error(`MUST_NOT_REACH takes addresses such as 10.0.0.4:5432, not "${noAddress}"`);
}

const { port, close } = await startPagePictures({
  port: setting('PORT', 4010, 0),
  drawingsAtOnce: setting('DRAWINGS_AT_ONCE', 2),
  timeLimitMs: setting('TIME_LIMIT_SECONDS', 20) * 1000,
  mustNotReach,
});
console.log(JSON.stringify({ port }));

const end = () => close().then(() => process.exit());
process.once('SIGTERM', end);
process.once('SIGINT', end);
// Only when another program has started this one with an IPC channel (`fork`), and is gone.
process.once('disconnect', end);
