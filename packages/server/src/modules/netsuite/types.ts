export type * from './__generated__/types.js';
export type * from './__generated__/netsuite-links.types.js';
export type * from './__generated__/netsuite-bank-feed.types.js';
export type { NetSuiteExpenseReport as NetSuiteExpenseReportProto } from './helpers/netsuite.helper.js';

/** What the `netSuiteAccount` query resolves to; its lists are read by field resolvers */
export type NetSuiteAccountProto = { id: string; accountId: string };
