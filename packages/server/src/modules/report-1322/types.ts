import type { Report1322Model } from './helpers/report-1322.helper.js';

export type * from './__generated__/types.js';
export type * from './__generated__/report-1322.types.js';

/** GraphQL `Report1322` parent: the forms of a year, as computed now or as finalized */
export type Report1322Proto = {
  model: Report1322Model;
  status: 'DRAFT' | 'FINAL';
  finalizedAt: Date | null;
  finalizeReason: string | null;
  differsFromFinal: boolean | null;
  isYearLocked: boolean;
};
