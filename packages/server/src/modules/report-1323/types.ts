import type { Report1323Model } from './helpers/report-1323.helper.js';

export type * from './__generated__/types.js';
export type * from './__generated__/report-1323.types.js';

/** GraphQL `Report1323` parent: the form of a year, as computed now or as finalized */
export type Report1323Proto = {
  model: Report1323Model;
  status: 'DRAFT' | 'FINAL';
  finalizedAt: Date | null;
  finalizeReason: string | null;
  differsFromFinal: boolean | null;
  isYearLocked: boolean;
};
