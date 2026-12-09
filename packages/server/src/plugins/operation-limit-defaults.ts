import type { OperationLimits } from '@accounter/yoga-plugin-agent-api';

/**
 * The limits this server gets when the environment sets none (`GRAPHQL_MAX_*`, see
 * `environment.ts`). The plugin that enforces them is `useOperationLimits` of
 * `@accounter/yoga-plugin-agent-api`.
 *
 * They apply to every caller, so they are calibrated on the operations this repo itself sends:
 * each is about twice the largest first-party operation, and never below a floor (depth 12,
 * aliases 30, root fields 20, fields 1,500). Measured over all 349 of them (web app, scraper app,
 * email gateway, MCP server, gmail listener) when these were set, in December 2026:
 *
 * | Limit      | Largest | Held by                                     | Default       |
 * | ---------- | ------- | ------------------------------------------- | ------------- |
 * | depth      | 8       | `TaxReport`, `ProfitAndLossReport`          | 16            |
 * | aliases    | 1       | `FetchCharge` and four more charge queries  | 30 (floor)    |
 * | rootFields | 2       | `UserContext`, `Step05Templates`            | 20 (floor)    |
 * | fields     | 522     | `TaxReport`                                 | 1,500 (floor) |
 *
 * `__tests__/operation-limits-calibration.test.ts` measures every first-party operation on each
 * run and fails once one passes 60% of a default: raise the default then (here and in
 * `.env.template`), before a caller is rejected.
 *
 * Kept here, apart from the plugin package, so that reading the environment needs no built
 * sibling package: the import above is a type, erased when this compiles.
 */
export const DEFAULT_OPERATION_LIMITS: OperationLimits = {
  depth: 16,
  aliases: 30,
  rootFields: 20,
  fields: 1500,
};
