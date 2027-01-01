import { createChangeSignal } from '../../../lib/change-signal.js';

/**
 * For the screens that carry a figure derived from discussions (the header's open-issues count, the
 * Discussions page's): they read it again once a discussion was started, answered, resolved,
 * reopened, re-kinded, edited or removed.
 */
export const {
  notify: notifyDiscussionsChanged,
  subscribe: onDiscussionsChanged,
  useOnChange: useOnDiscussionsChanged,
} = createChangeSignal();
