import type { MouseEvent, ReactElement } from 'react';
import { MessageSquare } from 'lucide-react';
import { t } from '../../../i18n/index.js';
import { cn } from '../../../lib/utils.js';
import { Tooltip } from '../../common/index.js';

/** What `discussionSummary` says of one item: how many discussions it carries, how many are open. */
export type DiscussionCounts = {
  /** Every discussion on the item (on a charge: and on the documents and transactions it holds). */
  total: number;
  /** How many of them are open issues. */
  open: number;
};

/**
 * What a table of a charge's documents or transactions needs to show the counter on each row and
 * to open the discussions on one: given by the charge's details, where the Discussions section
 * is. A table shown anywhere else is given none, and shows no counters.
 */
export type ItemDiscussions = {
  /** The counts by the id of the item; an item with no entry shows no counter. */
  summaries: ReadonlyMap<string, DiscussionCounts>;
  /** Opens the discussions on one item. */
  onOpen: (itemId: string) => void;
};

/**
 * The counters of a screen's rows, from the `discussionSummary` its query reads next to them (the
 * rows' own fragments leave it out: other screens read them too), and what pressing one does.
 */
export function itemDiscussionsOf(
  items: readonly { id: string; discussionSummary?: DiscussionCounts | null }[],
  onOpen: (itemId: string) => void,
): ItemDiscussions {
  return {
    summaries: new Map(
      items.flatMap(({ id, discussionSummary }) =>
        discussionSummary ? [[id, discussionSummary] as const] : [],
      ),
    ),
    onOpen,
  };
}

type Props = {
  /** From `discussionSummary`. Nothing is shown until it arrives, or while it counts none. */
  summary: DiscussionCounts | null | undefined;
  /**
   * Called when the counter is pressed, for a counter that leads somewhere (a document or
   * transaction row opens the discussions on it). Without it, the counter only explains itself.
   */
  onOpen?: () => void;
  className?: string;
};

/** What the counter says, as its tooltip and screen readers name it. */
export function discussionCounterText({ total, open }: DiscussionCounts): string {
  if (open > 0) {
    const issues = open === 1 ? t('1 open issue') : t('{count} open issues', { count: open });
    return total > open ? t('{issues}, {total} discussions in all', { issues, total }) : issues;
  }
  return total === 1
    ? t('1 discussion, none open')
    : t('{total} discussions, none open', { total });
}

/**
 * The speech-bubble counter of a charge, document or transaction row (V1 to V3), in three looks:
 *
 * - open issues: filled, with the number of them;
 * - only notes and resolved issues: outlined, with no number, so that a reviewer can tell an
 *   explanation exists before asking;
 * - no discussions: nothing.
 */
export function DiscussionCounter({ summary, onOpen, className }: Props): ReactElement | null {
  if (!summary || summary.total <= 0) {
    return null;
  }
  const hasOpen = summary.open > 0;
  const text = discussionCounterText(summary);

  return (
    <Tooltip
      asChild
      content={
        <div className="flex flex-col gap-0.5">
          <span className="font-medium">{t('Discussions')}</span>
          <span>{text}</span>
          {onOpen && <span>{t('Show them')}</span>}
        </div>
      }
    >
      <button
        type="button"
        aria-label={t('Discussions: {text}', { text })}
        data-discussion-counter={hasOpen ? 'open' : 'quiet'}
        // The row toggles on click elsewhere; the counter explains itself, or opens its item.
        onClick={(event: MouseEvent<HTMLButtonElement>) => {
          event.stopPropagation();
          onOpen?.();
        }}
        className={cn(
          'inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-xs font-medium tabular-nums',
          onOpen ? 'cursor-pointer hover:opacity-80' : 'cursor-default',
          hasOpen
            ? 'border-amber-600 bg-amber-600 text-white'
            : 'border-amber-400 bg-transparent text-amber-700',
          className,
        )}
      >
        <MessageSquare className="size-3.5" aria-hidden />
        {hasOpen && summary.open}
      </button>
    </Tooltip>
  );
}
