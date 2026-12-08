import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { GUILD, oneBusiness } from '../native/__tests__/native-harness.js';
import { queryTool } from '../native/tools.js';
import { NativeUpstream } from '../native/upstream.js';
import { executeRegisteredTool } from '../tools/execute.js';
import { UpstreamError, UpstreamGraphQLClient } from '../upstream/graphql-client.js';

/**
 * Practical performance & timeout validation for a read. Deterministic and
 * service-free: the upstream is an injected `fetchImpl`, so the numbers reflect
 * our own pipeline overhead (validation → policy → handler → parsing the
 * operation → sending it → encoding the result), not a real network.
 *
 * Kept lightweight enough to run in the normal suite; it also writes a short
 * benchmark summary artifact to `packages/mcp-server/bench/summary.md`.
 */

const BUSINESS = GUILD;
const authContext = oneBusiness;

const CHARGES_RESPONSE = {
  data: {
    allCharges: {
      nodes: [
        {
          id: 'charge-1',
          userDescription: 'Coffee',
          owner: { id: BUSINESS, name: 'Acme Ltd' },
          totalAmount: { raw: -12.5, currency: 'ILS' },
          minEventDate: '2026-01-05',
        },
      ],
      pageInfo: { totalPages: 1, totalRecords: 1 },
    },
  },
};

/**
 * A `fetch` that resolves after `delayMs`, honoring the abort signal. A zero
 * delay resolves immediately (no timer) so the load scenario measures pure
 * pipeline overhead rather than macrotask scheduling.
 */
function delayedFetch(delayMs: number, body: unknown): typeof fetch {
  return ((_url: string, init?: { signal?: AbortSignal }) => {
    if (delayMs === 0) {
      return Promise.resolve({ ok: true, status: 200, json: async () => body } as Response);
    }
    return new Promise((resolve, reject) => {
      const signal = init?.signal;
      const abortError = () => Object.assign(new Error('aborted'), { name: 'AbortError' });
      // Match real fetch: if the signal is already aborted, reject immediately
      // rather than waiting for an 'abort' event that will never fire.
      if (signal?.aborted) {
        reject(abortError());
        return;
      }
      const timer = setTimeout(
        () => resolve({ ok: true, status: 200, json: async () => body } as Response),
        delayMs,
      );
      signal?.addEventListener(
        'abort',
        () => {
          clearTimeout(timer);
          reject(abortError());
        },
        { once: true },
      );
    });
  }) as unknown as typeof fetch;
}

/** The GraphQL server the tools send to, answering at once. */
function fastUpstream(): NativeUpstream {
  return new NativeUpstream({
    endpoint: 'http://upstream.local/graphql',
    timeoutMs: 1000,
    agentClient: 'accounter-mcp/perf',
    fetchImpl: (async () =>
      new Response(JSON.stringify(CHARGES_RESPONSE), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })) as unknown as typeof fetch,
  });
}

const CHARGES_QUERY = /* GraphQL */ `
  query {
    allCharges(filters: { fromDate: "2026-01-01" }) {
      nodes {
        id
        userDescription
        owner {
          id
          name
        }
        totalAmount {
          raw
          currency
        }
        minEventDate
      }
      pageInfo {
        totalPages
        totalRecords
      }
    }
  }
`;

function percentile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  // Nearest-rank: the q-th percentile is the ceil(q·n)-th value (1-indexed), so
  // p95 of 100 samples is the 95th value, not the 96th.
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1));
  return sorted[index];
}

// Generous CI-safe ceilings for our in-process overhead per read-only call.
const P95_TARGET_MS = 25;
const LOAD_CALLS = 500;
const CONCURRENCY = 50;

let summary: {
  latencySamples: number;
  p50: number;
  p95: number;
  max: number;
  loadCalls: number;
  concurrency: number;
  throughputPerSec: number;
} | null = null;

async function callCharges(graphql: NativeUpstream, auth = authContext()) {
  return executeRegisteredTool({
    tool: queryTool,
    rawArgs: { query: CHARGES_QUERY },
    auth,
    correlationId: 'perf',
    graphql,
  });
}

describe('read-only tool call load', () => {
  it('keeps per-call p95 latency within target', async () => {
    const auth = authContext();
    const graphql = fastUpstream();

    // True per-call latency: measured sequentially so the sample reflects
    // pipeline cost, not queueing behind concurrent calls. Warm up first.
    for (let i = 0; i < 20; i++) await callCharges(graphql, auth);

    const durations: number[] = [];
    for (let i = 0; i < 100; i++) {
      const start = performance.now();
      const result = await callCharges(graphql, auth);
      durations.push(performance.now() - start);
      expect(result.isError).toBeUndefined();
    }
    durations.sort((a, b) => a - b);

    const partial = {
      latencySamples: durations.length,
      p50: percentile(durations, 0.5),
      p95: percentile(durations, 0.95),
      max: durations[durations.length - 1],
    };
    summary = { ...partial, loadCalls: 0, concurrency: 0, throughputPerSec: 0 };

    expect(partial.p95).toBeLessThan(P95_TARGET_MS);
  });

  it('sustains throughput under baseline concurrency with no errors', async () => {
    const auth = authContext();
    const graphql = fastUpstream();

    const start = performance.now();
    let completed = 0;
    // Fixed-size worker pool draining a shared counter keeps `CONCURRENCY`
    // calls in flight at once.
    let issued = 0;
    await Promise.all(
      Array.from({ length: CONCURRENCY }, async () => {
        for (;;) {
          // Claim a slot atomically (read-then-increment with no await between)
          // so the pool issues exactly LOAD_CALLS across all workers.
          const current = issued++;
          if (current >= LOAD_CALLS) break;
          const result = await callCharges(graphql, auth);
          expect(result.isError).toBeUndefined();
          completed++;
        }
      }),
    );
    const elapsedMs = performance.now() - start;
    const throughputPerSec = (completed / elapsedMs) * 1000;

    expect(completed).toBe(LOAD_CALLS);
    if (summary) {
      summary = { ...summary, loadCalls: completed, concurrency: CONCURRENCY, throughputPerSec };
    }
  });
});

describe('timeout and retry behavior', () => {
  it('aborts a slow upstream past the budget and surfaces a retryable TIMEOUT_ERROR', async () => {
    const fetchImpl = vi.fn(delayedFetch(100, CHARGES_RESPONSE));
    const client = new UpstreamGraphQLClient({
      endpoint: 'http://upstream.local/graphql',
      timeoutMs: 25,
      maxRetries: 2,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    await expect(
      client.query({ query: 'query { x }' }, { correlationId: 'perf' }),
    ).rejects.toMatchObject({ code: 'TIMEOUT_ERROR', retryable: true });

    // 1 initial attempt + 2 retries, since a timeout is retryable.
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it('does not send a call it refuses (only retryable failures loop)', async () => {
    const fetchImpl = vi.fn();
    const result = await executeRegisteredTool({
      tool: queryTool,
      rawArgs: { query: 'mutation { addTag(name: "x") }' }, // not a read → refused, no upstream call
      auth: authContext(),
      correlationId: 'perf',
      graphql: new NativeUpstream({
        endpoint: 'http://upstream.local/graphql',
        timeoutMs: 1000,
        agentClient: 'accounter-mcp/perf',
        fetchImpl: fetchImpl as unknown as typeof fetch,
      }),
    });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toMatch(/^VALIDATION_ERROR: /);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('completes a delayed-but-within-budget upstream response successfully', async () => {
    const client = new UpstreamGraphQLClient({
      endpoint: 'http://upstream.local/graphql',
      timeoutMs: 200,
      fetchImpl: delayedFetch(15, CHARGES_RESPONSE),
    });
    const data = await client.query<{ allCharges: { nodes: unknown[] } }>(
      { query: 'query { allCharges { nodes { id } } }' },
      { correlationId: 'perf' },
    );
    expect(data.allCharges.nodes).toHaveLength(1);
  });

  it('is UpstreamError, not a raw error, when the budget is exceeded', async () => {
    const client = new UpstreamGraphQLClient({
      endpoint: 'http://upstream.local/graphql',
      timeoutMs: 10,
      maxRetries: 0,
      fetchImpl: delayedFetch(100, CHARGES_RESPONSE),
    });
    await expect(
      client.query({ query: 'query { x }' }, { correlationId: 'perf' }),
    ).rejects.toBeInstanceOf(UpstreamError);
  });
});

afterAll(() => {
  if (!summary) return;
  const artifactPath = fileURLToPath(new URL('../../bench/summary.md', import.meta.url));
  const lines = [
    '# MCP server — benchmark summary',
    '',
    '_Generated by `packages/mcp-server/src/__tests__/perf.test.ts`. Numbers reflect in-process',
    'pipeline overhead (validation → policy → handler → upstream) with a mocked upstream._',
    '',
    '## Read latency',
    '',
    `- Scenario: \`accounter_query\` listing charges (${summary.latencySamples} sequential samples)`,
    `- p50: ${summary.p50.toFixed(3)} ms`,
    `- p95: ${summary.p95.toFixed(3)} ms (target < ${P95_TARGET_MS} ms)`,
    `- max: ${summary.max.toFixed(3)} ms`,
    '',
    '## Throughput under baseline concurrency',
    '',
    `- ${summary.loadCalls} calls at concurrency ${summary.concurrency}`,
    `- throughput: ${summary.throughputPerSec.toFixed(0)} calls/sec (0 errors)`,
    '',
    '## Timeout & retry',
    '',
    '- A slow upstream past the timeout budget aborts and surfaces a retryable `TIMEOUT_ERROR`.',
    '- Retryable failures loop up to `maxRetries` (1 + 2 attempts observed); a call the server',
    '  refuses is not sent at all.',
    '- A delayed-but-within-budget response completes successfully.',
    '',
  ];
  mkdirSync(dirname(artifactPath), { recursive: true });
  writeFileSync(artifactPath, lines.join('\n'), 'utf8');
  // eslint-disable-next-line no-console
  console.log(
    `[perf] p50=${summary.p50.toFixed(2)}ms p95=${summary.p95.toFixed(2)}ms max=${summary.max.toFixed(
      2,
    )}ms (${summary.concurrency} concurrent) → ${artifactPath}`,
  );
});
