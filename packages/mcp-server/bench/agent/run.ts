/* eslint-disable no-console */
import { writeFileSync } from 'node:fs';
import { discover, scenarios, type Params, type Scenario } from './scenarios.js';
import { McpSession, type RecordedCall } from './session.js';

/**
 * Runs every scenario both ways against one MCP server and prints what each way cost.
 *
 *     BENCH_MCP_URL=http://127.0.0.1:3000/mcp yarn workspace @accounter/mcp-server bench:agent
 *
 * The server needs `MCP_LEGACY_TOOLS=listed` or `callable`, so that both sets of tools answer.
 * `BENCH_WRITES=1` also runs the scenario that changes data (it writes back the values that are
 * already there). `--json <file>` saves every measurement, `--only <id,id>` runs some scenarios,
 * `--trace` lists every call a scenario made.
 */

const url = process.env['BENCH_MCP_URL'] ?? 'http://127.0.0.1:3000/mcp';
const allowWrites = process.env['BENCH_WRITES'] === '1';
const bulkSize = Number(process.env['BENCH_BULK'] ?? 20);
const jsonPath = argument('--json');
const only = argument('--only')?.split(',');
const trace = process.argv.includes('--trace');

function argument(name: string): string | undefined {
  const at = process.argv.indexOf(name);
  return at === -1 ? undefined : process.argv[at + 1];
}

interface Cost {
  calls: number;
  chars: number;
  ms: number;
}

interface Outcome {
  id: string;
  title: string;
  legacy: Cost;
  /** The search an agent runs before it has seen this kind of task. */
  discovery: Cost;
  native: Cost;
  sameAnswer: boolean;
  error?: string;
}

const costOf = (calls: RecordedCall[]): Cost => ({
  calls: calls.length,
  chars: calls.reduce((sum, call) => sum + call.chars, 0),
  ms: calls.reduce((sum, call) => sum + call.ms, 0),
});

const add = (a: Cost, b: Cost): Cost => ({
  calls: a.calls + b.calls,
  chars: a.chars + b.chars,
  ms: a.ms + b.ms,
});

const NOTHING: Cost = { calls: 0, chars: 0, ms: 0 };

async function runScenario(
  session: McpSession,
  scenario: Scenario,
  params: Params,
): Promise<Outcome> {
  const outcome: Outcome = {
    id: scenario.id,
    title: scenario.title,
    legacy: NOTHING,
    discovery: NOTHING,
    native: NOTHING,
    sameAnswer: false,
  };
  try {
    let mark = session.mark;
    const legacyAnswer = await scenario.legacy(session, params);
    outcome.legacy = costOf(session.since(mark));

    mark = session.mark;
    if (scenario.intent) {
      await session.call('accounter_search', { intents: [scenario.intent] }, 'discovery');
    }
    outcome.discovery = costOf(session.since(mark));

    mark = session.mark;
    const nativeAnswer = await scenario.native(session, params);
    outcome.native = costOf(session.since(mark));

    outcome.sameAnswer = JSON.stringify(legacyAnswer) === JSON.stringify(nativeAnswer);
    if (!outcome.sameAnswer) {
      outcome.error = `answers differ: ${describeDifference(legacyAnswer, nativeAnswer)}`;
    }
  } catch (error) {
    outcome.error = (error as Error).message;
  }
  return outcome;
}

/** Where two answers part, without printing the data itself. */
function describeDifference(legacy: unknown, native: unknown): string {
  if (Array.isArray(legacy) && Array.isArray(native)) {
    const inNative = new Set(native.map(String));
    const inLegacy = new Set(legacy.map(String));
    const onlyLegacy = legacy.filter(item => !inNative.has(String(item))).length;
    const onlyNative = native.filter(item => !inLegacy.has(String(item))).length;
    return `${legacy.length} against ${native.length} items; ${onlyLegacy} only in the first, ${onlyNative} only in the second`;
  }
  if (legacy && native && typeof legacy === 'object' && typeof native === 'object') {
    const keys = new Set([...Object.keys(legacy), ...Object.keys(native)]);
    const differing = [...keys].filter(
      key =>
        JSON.stringify((legacy as Record<string, unknown>)[key]) !==
        JSON.stringify((native as Record<string, unknown>)[key]),
    );
    return `under ${differing.join(', ')}`;
  }
  return 'the two values are not equal';
}

/** What the per-capability tools cost when all of them were listed in full, as before. */
async function fullLegacyListing(): Promise<number | null> {
  try {
    process.env['MCP_PUBLIC_BASE_URL'] ??= 'http://localhost:1';
    process.env['AUTH0_ISSUER_URL'] ??= 'https://example.invalid/';
    process.env['AUTH0_AUDIENCE'] ??= 'benchmark';
    process.env['GRAPHQL_UPSTREAM_URL'] ??= 'http://localhost:1/graphql';
    const { toolRegistry } = await import('../../src/tools/registry-instance.js');
    return JSON.stringify(toolRegistry.describe()).length;
  } catch {
    return null;
  }
}

const NATIVE_TOOLS = new Set([
  'accounter_search',
  'accounter_query',
  'accounter_mutate',
  'accounter_feedback',
]);

const number = (value: number): string => value.toLocaleString('en-US');
const ratio = (before: number, after: number): string =>
  after === 0
    ? before === 0
      ? '='
      : 'all'
    : `${(before / after).toFixed(before / after >= 10 ? 0 : 1)}×`;

async function main(): Promise<void> {
  const session = new McpSession(url);
  const { instructions, protocolVersion } = await session.initialize();
  const tools = await session.listTools();
  const nativeListing = JSON.stringify(tools.filter(tool => NATIVE_TOOLS.has(tool.name))).length;
  const listing = JSON.stringify(tools).length;
  const legacyListing = await fullLegacyListing();

  const params = await discover(session, process.env, bulkSize);
  console.error(
    `Month ${params.month.label}, year ${params.year.from} to ${params.year.to}, ${params.documents.length} documents for the bulk change.`,
  );
  const outcomes: Outcome[] = [];
  for (const scenario of scenarios) {
    if (only && !only.includes(scenario.id)) {
      continue;
    }
    if (scenario.writes && !allowWrites) {
      continue;
    }
    const from = session.mark;
    const outcome = await runScenario(session, scenario, params);
    outcomes.push(outcome);
    if (trace) {
      for (const call of session.since(from)) {
        console.error(`     ${call.phase} ${call.tool}: ${number(call.chars)} characters`);
      }
    }
    console.error(
      `${outcome.sameAnswer ? 'ok  ' : 'FAIL'} ${scenario.id}${outcome.error ? `: ${outcome.error}` : ''}`,
    );
  }

  const lines: string[] = [
    `Protocol ${protocolVersion}; ${tools.length} tools listed; ${outcomes.length} scenarios.`,
    '',
    '### What a session carries before the first question',
    '',
    '| | Characters |',
    '| --- | ---: |',
    ...(legacyListing === null
      ? []
      : [`| Tool list, per-capability tools in full (before) | ${number(legacyListing)} |`]),
    `| Tool list, the four schema-native tools | ${number(nativeListing)} |`,
    `| Tool list as served now (${tools.length} tools) | ${number(listing)} |`,
    `| Instructions | ${number(instructions.length)} |`,
    '',
    '### Per task',
    '',
    '| Task | Before: calls | Before: characters | After: calls | After: characters | First time: search | Fewer calls | Fewer characters | Same answer |',
    '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :---: |',
  ];
  let legacyTotal = NOTHING;
  let nativeTotal = NOTHING;
  let discoveryTotal = NOTHING;
  for (const outcome of outcomes) {
    legacyTotal = add(legacyTotal, outcome.legacy);
    nativeTotal = add(nativeTotal, outcome.native);
    discoveryTotal = add(discoveryTotal, outcome.discovery);
    lines.push(
      `| ${outcome.title} | ${outcome.legacy.calls} | ${number(outcome.legacy.chars)} | ${outcome.native.calls} | ${number(outcome.native.chars)} | ${number(outcome.discovery.chars)} | ${ratio(outcome.legacy.calls, outcome.native.calls)} | ${ratio(outcome.legacy.chars, outcome.native.chars)} | ${outcome.sameAnswer ? 'yes' : 'NO'} |`,
    );
  }
  lines.push(
    `| **All tasks** | **${legacyTotal.calls}** | **${number(legacyTotal.chars)}** | **${nativeTotal.calls}** | **${number(nativeTotal.chars)}** | **${number(discoveryTotal.chars)}** | **${ratio(legacyTotal.calls, nativeTotal.calls)}** | **${ratio(legacyTotal.chars, nativeTotal.chars)}** | |`,
  );

  if (legacyListing !== null) {
    const before = legacyListing + legacyTotal.chars;
    const after = nativeListing + instructions.length + nativeTotal.chars + discoveryTotal.chars;
    lines.push(
      '',
      '### One session that does every task once',
      '',
      '| | Calls | Characters in context | About, in tokens |',
      '| --- | ---: | ---: | ---: |',
      `| Before: tool list + results | ${legacyTotal.calls} | ${number(before)} | ${number(Math.round(before / 4))} |`,
      `| After: tool list + instructions + a search per task + results | ${nativeTotal.calls + discoveryTotal.calls} | ${number(after)} | ${number(Math.round(after / 4))} |`,
      `| | ${ratio(legacyTotal.calls, nativeTotal.calls + discoveryTotal.calls)} | ${ratio(before, after)} | |`,
      '',
      `Time on tool calls: ${number(legacyTotal.ms)} ms before, ${number(nativeTotal.ms + discoveryTotal.ms)} ms after.`,
    );
  }
  console.log(lines.join('\n'));

  if (jsonPath) {
    writeFileSync(
      jsonPath,
      JSON.stringify(
        {
          protocolVersion,
          listing: { legacyFull: legacyListing, native: nativeListing, served: listing },
          instructions: instructions.length,
          outcomes,
        },
        null,
        2,
      ),
    );
  }
  if (outcomes.some(outcome => !outcome.sameAnswer)) {
    process.exitCode = 1;
  }
}

await main();
