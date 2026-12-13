# Agent benchmark

What does a task cost an agent, in tool calls and in text it has to read? This benchmark does the
same tasks twice against one MCP server and one database: once with the per-capability tools
(`accounter_get_charges`, `accounter_search_charges`, …), once with the four schema-native tools
(`accounter_search`, `accounter_query`, `accounter_mutate`, `accounter_feedback`). It checks that
both ways give the same answer, and only then compares what they cost.

The tasks are the ones agents were actually given in Accounter sessions: closing a month, counting
what is incomplete, reviewing a supplier, reading a VAT report, changing many documents.

## Run it

It needs a running MCP server that answers both sets of tools (`MCP_LEGACY_TOOLS=listed` or
`callable`) and, for the last scenario, write tools (`MCP_ENABLE_WRITE_TOOLS=1`). The "before" side
makes more calls than the default rate limit allows in a minute, so raise it for the run:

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
  first message whatever the agent goes on to do. The size of the full per-capability tool list is
  taken from the registry, since the server no longer lists those tools in full.

## How both sides are kept fair

- The "before" side is a careful agent, not a clumsy one. It turns off the detail it does not need,
  asks for the largest page, follows the tool's own advice when a page comes back cut (shrink the
  page, start over), and halves a date range when a tool without paging hits its cap.
- The "after" side uses a ready-made operation when the catalog has one, and writes a query when it
  does not. Lists are followed to the end (`offset` when the text was cut, the cursor when the
  server has more).
- Both sides must return the same answer: the same ids, the same counts, the same totals. A scenario
  whose answers differ fails the run. The compact text of the native tools is parsed back into rows
  for this (`table.ts`), which is also the check that nothing is lost in that format.
- Neither side makes mistakes. Real agents do, on both sides; the scripted run is the floor.

## Scenarios

| Scenario               | Before                                                                               | After                                                   |
| ---------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------- |
| `which-business`       | `list_business_memberships`                                                          | Nothing: the instructions name the user's businesses    |
| `month-incomplete`     | `get_charges`, then `search_charges` once per reason (a row does not say its reason) | `chargesMissingInfo`: each row carries its reasons      |
| `incomplete-by-reason` | `search_charges` with page size 1, once per reason and once for any                  | One query, one alias per reason, `first: 0`             |
| `one-charge`           | `get_charges`, `get_ledger_records`, `get_misc_expenses`                             | `chargeDetails`                                         |
| `resolve-name`         | `list_businesses`                                                                    | `searchBusinesses`                                      |
| `vat-month`            | `vat_report`                                                                         | `vatReportSummary`                                      |
| `ledger-balance`       | `get_ledger_records` over halved date ranges, summed by the reader                   | `ledgerBalances`: the server sums                       |
| `audit-counterparty`   | `get_charges`, then `get_documents` over halved date ranges                          | `searchCharges` and `searchDocuments`, each to its end  |
| `status-counts`        | `search_charges` with page size 1, once per status                                   | One query, one alias per status                         |
| `bulk-documents`       | `update_document` once per document                                                  | One `accounter_mutate` with `each`, applied all or none |

## Results

From a run against a copy of real books. Absolute sizes depend on the data, so they are left out
here; the ratios are what carries over. Run it on your own data for the numbers.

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

|                                                   | Characters |
| ------------------------------------------------- | ---------: |
| Tool list, 42 per-capability tools in full        |    154,544 |
| Tool list, the four schema-native tools           |     11,560 |
| Tool list in `listed` mode (the four, plus stubs) |     22,814 |
| Instructions (a user with four businesses)        |      2,307 |

A session that does every task once, counting the tool list, the instructions and a search before
every task, reads 8.0× fewer characters with the native tools and makes 20 calls where it made 64.

### Where it does not win

- A lookup that was already one small call stays one small call (`resolve-name`, `vat-month`). If
  that is the first thing a session does, the search in front of it costs more than the lookup
  saves: a search answer is 2,500 to 7,000 characters.
- That is paid back by the tool list, which is 143,000 characters smaller: more than twenty-five
  searches before the native tools have cost what the old list cost at the start of every session.
- A list that really is long stays long. `audit-counterparty` still reads every document row; the
  rows are smaller, not fewer.
