import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { graphql } from 'react-relay';
import { AccounterBarSpinner } from '@/components/ui/accounter-spinner.js';
import { Button } from '@/components/ui/button.js';
import type { StartDiscussionInput } from '../../../gql/schema-types.js';
import { useStartDiscussion } from '../../../hooks/use-start-discussion.js';
import { t } from '../../../i18n/index.js';
import type { ChargeDiscussionsSectionQuery } from '../../../relay/__generated__/ChargeDiscussionsSectionQuery.graphql.js';
import { useSectionQuery } from '../../../relay/section-query.js';
import { notifyDiscussionsChanged } from './discussion-changes.js';
import { DiscussionComposer } from './discussion-composer.js';
import { discussionItemKeyOf, type DiscussionItemOption } from './discussion-items.js';
import { DiscussionTabs, type DiscussionsTab } from './discussion-tabs.js';
import { useDiscussionActions } from './use-discussion-actions.js';

const chargeDiscussionsSectionQuery = graphql`
  query ChargeDiscussionsSectionQuery($chargeId: UUID!) {
    charge(chargeId: $chargeId) {
      id
      discussions {
        id
        isOpen
        onCharge {
          id
        }
        onDocument {
          id
        }
        onTransaction {
          id
        }
        ...sharedFragments_DiscussionViewFields @relay(mask: false)
      }
    }
  }
`;

export type ChargeDiscussionsSummary = {
  /** Every discussion the charge shows: its own, and those on its documents and transactions. */
  total: number;
  /** How many of them are open issues. */
  open: number;
};

type Props = {
  chargeId: string;
  /** The business that owns the charge: whose members can be mentioned. */
  businessId: string;
  /** From the charge's details (`discussionSummary`): decides whether there is anything to fetch. */
  summary: ChargeDiscussionsSummary;
  /** What a discussion can be started on: the charge first, then its documents and transactions. */
  items: readonly DiscussionItemOption[];
  /**
   * The key of the item (one of `items`) to show the discussions of, when a counter on a document
   * or transaction row opened the section: only its discussions are listed, and the composer
   * starts on it. Null shows every discussion of the charge.
   */
  itemKey?: string | null;
  /** Shows every discussion of the charge again. */
  onClearItem?: () => void;
  /** Called after a discussion was started or answered: the charge's details are read again. */
  onChange: () => void;
};

/**
 * The discussions of a charge (F1): its own, and those on the documents and transactions it holds,
 * each naming its item, with a composer to start one and a reply box under each. "Open" lists the
 * open issues; "All" lists every discussion, open issues first.
 *
 * The charge's details show the section only once the charge has a discussion; the first one is
 * started from the charge's actions menu (`StartChargeDiscussionDialog`). The composer here starts
 * more. The discussions are fetched only when the summary says there are some. They are fetched again when
 * the summary changes (a discussion was started, here or elsewhere) and after any change made
 * here: a reply, an edit or a removal change no count, and the rest may leave it as it was.
 * Resolve, reopen, change the kind, edit and remove show on each discussion and message where the
 * API allows them.
 */
export function ChargeDiscussionsSection({
  chargeId,
  businessId,
  summary,
  items,
  itemKey = null,
  onClearItem,
  onChange,
}: Props): ReactElement {
  const hasDiscussions = summary.total > 0;
  const [{ data, fetching, error }, refetch] = useSectionQuery<ChargeDiscussionsSectionQuery>(
    chargeDiscussionsSectionQuery,
    { chargeId },
    { pause: !hasDiscussions },
  );
  const allDiscussions = data?.charge.discussions;
  const discussions = useMemo(
    () =>
      itemKey
        ? allDiscussions?.filter(discussion => discussionItemKeyOf(discussion) === itemKey)
        : allDiscussions,
    [allDiscussions, itemKey],
  );
  const [tab, setTab] = useState<DiscussionsTab>(summary.open > 0 ? 'open' : 'all');
  // Pressing the counter of another item shows that item's open issues, if it has any, and its
  // notes and resolved issues otherwise. Set while rendering, so the list renders once with it.
  const [shownItemKey, setShownItemKey] = useState(itemKey);
  if (shownItemKey !== itemKey) {
    setShownItemKey(itemKey);
    if (itemKey) {
      setTab(discussions?.some(discussion => discussion.isOpen) ? 'open' : 'all');
    }
  }
  const { startDiscussion } = useStartDiscussion();

  // The summary arrives with the charge's details, which are read again after every change to
  // the charge. A different count means the discussions changed: read them again.
  const summaryKey = `${summary.total}:${summary.open}`;
  const lastSummaryKey = useRef(summaryKey);
  useEffect(() => {
    if (lastSummaryKey.current === summaryKey) {
      return;
    }
    lastSummaryKey.current = summaryKey;
    if (hasDiscussions) {
      void refetch();
    }
  }, [summaryKey, hasDiscussions, refetch]);

  // A new discussion adds one to the count, so the details being read again brings it in.
  const start = useCallback(
    async (input: StartDiscussionInput): Promise<boolean> => {
      const started = await startDiscussion({ input });
      if (!started) {
        return false;
      }
      notifyDiscussionsChanged();
      onChange();
      return true;
    },
    [startDiscussion, onChange],
  );

  // A reply changes no count, so the discussions are read again here. Resolving, reopening and
  // changing the kind move the open count, which the charge's details carry; editing and removing
  // move none. Either way the discussions are read again here, since a change can leave the counts
  // as they were (a resolved issue turned into a note), and the charge's details are read again
  // for the counts that did move.
  const changed = useCallback(() => {
    void refetch();
    onChange();
  }, [refetch, onChange]);
  const { reply, actions } = useDiscussionActions({ businessId, onChanged: changed });

  let list: ReactElement | null = null;
  if (hasDiscussions && discussions) {
    list = (
      <DiscussionTabs
        businessId={businessId}
        discussions={discussions}
        scope={itemKey ? t('this item') : t('this charge')}
        tab={tab}
        onTabChange={setTab}
        onReply={reply}
        actions={actions}
      />
    );
  } else if (hasDiscussions) {
    list =
      fetching || !error ? (
        <AccounterBarSpinner className="my-3 self-center text-gray-900" />
      ) : (
        <p className="py-2 text-sm text-destructive" role="alert">
          {t('Could not load the discussions of this charge.')}
        </p>
      );
  }

  const shownItem = itemKey ? items.find(option => option.key === itemKey) : undefined;
  return (
    <div className="flex flex-col gap-4" data-charge-discussions>
      <DiscussionComposer
        businessId={businessId}
        items={items}
        preferredItemKey={itemKey}
        onStart={start}
      />
      {itemKey && (
        <div className="flex flex-wrap items-center gap-2 text-sm" data-discussions-item-filter>
          <span>
            {t('Showing the discussions on')} <strong>{shownItem?.label ?? t('this item')}</strong>
          </span>
          <Button type="button" variant="outline" size="sm" onClick={onClearItem}>
            {t('Show all')}
          </Button>
        </div>
      )}
      {list}
    </div>
  );
}
