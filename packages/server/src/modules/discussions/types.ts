import type {
  IGetDiscussionMessagesByDiscussionIdsResult,
  IInsertDiscussionResult,
} from './__generated__/discussions.types.js';

export type * from './__generated__/types.js';
export type * from './__generated__/discussions.types.js';

/** A `discussions` row, as every query of the module returns it (some with more columns). */
export type DiscussionRow = IInsertDiscussionResult;

/** A `discussion_messages` row. */
export type DiscussionMessageRow = IGetDiscussionMessagesByDiscussionIdsResult;
