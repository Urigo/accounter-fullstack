import { t } from '../i18n/index.js';
import type { ResponseError } from './response-error.js';

/**
 * The code of the server's refusal of `deleteCharge` or `deleteDocument` when `discussionsToDelete`
 * is not the number of discussions the delete would take (`discussions-to-delete.helper.ts` in the
 * server's charges module).
 */
export const DISCUSSIONS_TO_DELETE_MISMATCH = 'DISCUSSIONS_TO_DELETE_MISMATCH';

/**
 * A delete the server refused because the item's discussions are not the number the dialog showed:
 * someone wrote or removed one meanwhile. `discussionsChanged` is the actual number, to show and
 * ask again with.
 */
export type DiscussionsChanged = { discussionsChanged: number };

export function isDiscussionsChanged(value: unknown): value is DiscussionsChanged {
  return (
    !!value &&
    typeof value === 'object' &&
    typeof (value as Partial<DiscussionsChanged>).discussionsChanged === 'number'
  );
}

/**
 * The actual number of discussions when `error` is the server's `DISCUSSIONS_TO_DELETE_MISMATCH`
 * refusal, which carries it in `extensions.discussions`; otherwise `null`.
 */
export function discussionsToDeleteMismatch(error: ResponseError | undefined): number | null {
  const refusal = error?.graphQLErrors.find(
    graphQLError => graphQLError.extensions?.code === DISCUSSIONS_TO_DELETE_MISMATCH,
  );
  const discussions = refusal?.extensions?.discussions;
  return typeof discussions === 'number' ? discussions : null;
}

/** "1 discussion", "3 discussions". */
export function discussionsLabel(count: number): string {
  return count === 1 ? t('1 discussion') : t('{count} discussions', { count });
}

/** "1 discussion", "3 discussions (1 open issue)". */
export function discussionsWithOpenLabel(total: number, open: number): string {
  return open > 0
    ? t('{discussions} ({open} open {issues})', {
        discussions: discussionsLabel(total),
        open,
        issues: open === 1 ? t('issue') : t('issues'),
      })
    : discussionsLabel(total);
}
