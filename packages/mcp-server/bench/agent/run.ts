/* eslint-disable no-console */
import { writeFileSync } from 'node:fs';
import { discover, scenarios, type Params, type Scenario } from './scenarios.js';
import { McpSession, type RecordedCall } from './session.js';

/**
 * Runs every scenario against one MCP server and prints what each task cost an agent.
 *
 *     BENCH_MCP_URL=http://127.0.0.1:3000/mcp yarn workspace @accounter/mcp-server bench:agent
 *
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
  /** The search an agent runs before it has seen this kind of task. */
  discovery: Cost;
  work: Cost;
  /** The task's answer was read out of the results. */
  answered: boolean;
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
    discovery: NOTHING,
    work: NOTHING,
    answered: false,
  };
  try {
    let mark = session.mark;
    if (scenario.intent) {
      await session.call('accounter_search', { intents: [scenario.intent] }, 'discovery');
    }
    outcome.discovery = costOf(session.since(mark));

    mark = session.mark;
    const answer = await scenario.run(session, params);
    outcome.work = costOf(session.since(mark));
    outcome.answered = answer !== undefined && answer !== null && !Number.isNaN(answer);
    if (!outcome.answered) {
      outcome.error = 'no answer could be read out of the results';
    }
  } catch (error) {
    outcome.error = (error as Error).message;
  }
  return outcome;
}

const number = (value: number): string => value.toLocaleString('en-US');

async function main(): Promise<void> {
  const session = new McpSession(url);
  const { instructions, protocolVersion } = await session.initialize();
  const tools = await session.listTools();
  const listing = JSON.stringify(tools).length;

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
      `${outcome.answered ? 'ok  ' : 'FAIL'} ${scenario.id}${outcome.error ? `: ${outcome.error}` : ''}`,
    );
  }

  const lines: string[] = [
    `Protocol ${protocolVersion}; ${tools.length} tools listed; ${outcomes.length} scenarios.`,
    '',
    '### What a session carries before the first question',
    '',
    '| | Characters |',
    '| --- | ---: |',
    `| Tool list (${tools.length} tools) | ${number(listing)} |`,
    `| Instructions | ${number(instructions.length)} |`,
    '',
    '### Per task',
    '',
    '| Task | Calls | Characters | First time: search | Answered |',
    '| --- | ---: | ---: | ---: | :---: |',
  ];
  let workTotal = NOTHING;
  let discoveryTotal = NOTHING;
  for (const outcome of outcomes) {
    workTotal = add(workTotal, outcome.work);
    discoveryTotal = add(discoveryTotal, outcome.discovery);
    lines.push(
      `| ${outcome.title} | ${outcome.work.calls} | ${number(outcome.work.chars)} | ${number(outcome.discovery.chars)} | ${outcome.answered ? 'yes' : 'NO'} |`,
    );
  }
  lines.push(
    `| **All tasks** | **${workTotal.calls}** | **${number(workTotal.chars)}** | **${number(discoveryTotal.chars)}** | |`,
  );

  const carried = listing + instructions.length + workTotal.chars + discoveryTotal.chars;
  lines.push(
    '',
    '### One session that does every task once',
    '',
    '| | Calls | Characters in context | About, in tokens |',
    '| --- | ---: | ---: | ---: |',
    `| Tool list + instructions + a search per task + results | ${workTotal.calls + discoveryTotal.calls} | ${number(carried)} | ${number(Math.round(carried / 4))} |`,
    '',
    `Time on tool calls: ${number(workTotal.ms + discoveryTotal.ms)} ms.`,
  );
  console.log(lines.join('\n'));

  if (jsonPath) {
    writeFileSync(
      jsonPath,
      JSON.stringify(
        { protocolVersion, listing, instructions: instructions.length, outcomes },
        null,
        2,
      ),
    );
  }
  if (outcomes.some(outcome => !outcome.answered)) {
    process.exitCode = 1;
  }
}

await main();
