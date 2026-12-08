# Agent benchmark

What does a task cost an agent, in tool calls and in text it has to read? This benchmark does real
tasks against one MCP server and one database, the way an agent does them with the four tools
(`accounter_search`, `accounter_query`, `accounter_mutate`, `accounter_feedback`), and counts.

The tasks are the ones agents were actually given in Accounter sessions: closing a month, counting
what is incomplete, reviewing a supplier, reading a VAT report, changing many documents.

## Run it

It needs a running MCP server and, for the last scenario, write tools (`MCP_ENABLE_WRITE_TOOLS=1`).
Raise the rate limit for the run, so that it measures the tools and not the limiter:

```bash
MCP_RATE_LIMIT_CONFIG='{"windowMs":60000,"max":100000}' yarn workspace @accounter/mcp-server dev
```

```bash
BENCH_MCP_URL=http://127.0.0.1:3000/mcp yarn workspace @accounter/mcp-server bench:agent
```

| Setting          | Meaning                                                                            |
| ---------------- | ---------------------------------------------------------------------------------- |
| `BENCH_MCP_URL`  | The server's MCP endpoint. Default `http://127.0.0.1:3000/mcp`.                    |
| `BENCH_BUSINESS` | Name or id of the business to work in. Default: see below.                         |
| `BENCH_MONTH`    | `YYYY-MM`. Default: the month before the newest dated charge.                      |
| `BENCH_WRITES=1` | Also run the scenario that writes. It writes back the values that are already set. |
| `BENCH_BULK`     | How many documents the write scenario changes. Default 20.                         |
| `--only a,b`     | Run only these scenarios.                                                          |
| `--trace`        | List every call a scenario made, with its size.                                    |
| `--json file`    | Save every measurement.                                                            |

Nothing in the code names a business, a person or an amount. The business, the month, the
counterparty, the charge and the documents are found in the data when the run starts (`discover` in
`scenarios.ts`): the business with the most charges that has a counterparty with enough documents,
the counterparty with the most documents in the twelve months that end with the chosen month. Those
lookups are the benchmark's own and are not counted. It runs against any Accounter database,
including a demo seed.

Only run `BENCH_WRITES=1` against a database you can throw away.

## What is measured

- **Calls**: tool calls the agent makes to finish the task.
- **Characters**: the text of every tool result, which is what enters the model's context. Divide by
  four for a rough number of tokens.
- **First time: search**: the `accounter_search` call an agent makes before a task it has not done
  in this session. It is reported next to the task, not inside it, so both a cold and a warm session
  can be read off the table.
- **What a session carries**: the tool list and the instructions, which are in context from the
  first message whatever the agent goes on to do.
- **Answered**: every scenario reads its answer (ids, counts, totals) back out of the compact text
  the tools return (`table.ts`). A run in which an answer cannot be read fails, so a change to
  `src/native/encode.ts` that loses a value shows up here.

The agent is scripted and makes no mistakes, so the numbers are a floor. It uses a ready-made
operation when the catalog has one and writes a query when it does not, and it follows lists to the
end (`offset` when the text was cut, the cursor when the server has more).

## Scenarios

| Scenario               | How it is done                                          |
| ---------------------- | ------------------------------------------------------- |
| `which-business`       | No call: the instructions name the user's businesses    |
| `month-incomplete`     | `chargesMissingInfo`: each row carries its reasons      |
| `incomplete-by-reason` | One query, one alias per reason, `first: 0`             |
| `one-charge`           | `chargeDetails`                                         |
| `resolve-name`         | `searchBusinesses`                                      |
| `vat-month`            | `vatReportSummary`                                      |
| `ledger-balance`       | `ledgerBalances`: the server sums                       |
| `audit-counterparty`   | `searchCharges` and `searchDocuments`, each to its end  |
| `status-counts`        | One query, one alias per status                         |
| `bulk-documents`       | One `accounter_mutate` with `each`, applied all or none |

## Results: the four tools against the per-capability tools they replaced

This server used to have one tool per capability (`accounter_get_charges`,
`accounter_search_charges` and 42 more). Before they were removed, this benchmark did every task
twice: once with those tools as a careful agent would use them (the detail it did not need turned
off, the largest page, the tools' own advice followed when a page came back cut, a date range halved
when a tool without paging hit its cap), once with the four. A scenario whose two answers differed
(in ids, counts or totals) failed the run. All ten gave the same answer.

These are the numbers of the last such run (8 December 2026), against a copy of real books. Absolute
sizes depend on the data, so they are left out here; the ratios are what carries over. To run the
comparison again, check out the commit before the removal and follow this README there:

```bash
git checkout "$(git log -1 --format=%H -- packages/mcp-server/src/tools/charges.ts)^"
```

| Scenario               | Calls before | Calls after | Fewer characters |
| ---------------------- | -----------: | ----------: | ---------------: |
| `which-business`       |            1 |           0 |              all |
| `month-incomplete`     |            8 |           1 |             6.1× |
| `incomplete-by-reason` |            8 |           1 |              32× |
| `one-charge`           |            3 |           1 |             2.2× |
| `resolve-name`         |            1 |           1 |             1.3× |
| `vat-month`            |            1 |           1 |             1.8× |
| `ledger-balance`       |            7 |           1 |             481× |
| `audit-counterparty`   |           12 |           3 |             8.3× |
| `status-counts`        |            3 |           1 |              29× |
| `bulk-documents`       |           20 |           1 |             3.4× |
| **All**                |       **64** |      **11** |          **12×** |

What a session carries before the first question does not depend on the data:

|                                            | Characters |
| ------------------------------------------ | ---------: |
| Tool list, 42 per-capability tools in full |    154,544 |
| Tool list, the four schema-native tools    |     11,560 |
| Instructions (a user with four businesses) |      2,307 |

The instructions are 2,196 characters since the removal, which took out their pointer to the old
tools.

A session that does every task once, counting the tool list, the instructions and a search before
every task, reads 8.0× fewer characters with the four tools and makes 20 calls where it made 64.

### Where it does not win

- A lookup that was already one small call stays one small call (`resolve-name`, `vat-month`). If
  that is the first thing a session does, the search in front of it costs more than the lookup
  saves: a search answer is 2,500 to 7,000 characters.
- That is paid back by the tool list, which is 143,000 characters smaller: more than twenty-five
  searches before the four tools have cost what the old list cost at the start of every session.
- A list that really is long stays long. `audit-counterparty` still reads every document row; the
  rows are smaller, not fewer.
