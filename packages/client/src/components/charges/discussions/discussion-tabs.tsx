import type { ReactElement } from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs.js';
import type { DiscussionViewFieldsFragmentDoc } from '../../../gql/graphql.js';
import type { FragmentType } from '../../../gql/index.js';
import type { ReplyToDiscussionInput } from '../../../gql/schema-types.js';
import { t } from '../../../i18n/index.js';
import type { DiscussionActions } from './discussion-actions.js';
import { DiscussionReplyBox } from './discussion-reply-box.js';
import { DiscussionView } from './discussion-view.js';

/** What the tabs need of a discussion: whether it is open, and what `DiscussionView` shows. */
export type TabbedDiscussion = { id: string; isOpen: boolean } & FragmentType<
  typeof DiscussionViewFieldsFragmentDoc
>;

export type DiscussionsTab = 'open' | 'all';

function DiscussionList({
  businessId,
  discussions,
  empty,
  onReply,
  actions,
}: {
  businessId: string;
  discussions: readonly TabbedDiscussion[];
  empty: string;
  onReply: (input: ReplyToDiscussionInput) => Promise<boolean>;
  actions: DiscussionActions;
}): ReactElement {
  if (discussions.length === 0) {
    return <p className="py-2 text-sm text-muted-foreground">{empty}</p>;
  }
  return (
    <div className="flex flex-col gap-3">
      {discussions.map(discussion => (
        <DiscussionView key={discussion.id} data={discussion} actions={actions}>
          <DiscussionReplyBox
            businessId={businessId}
            discussionId={discussion.id}
            onReply={onReply}
          />
        </DiscussionView>
      ))}
    </div>
  );
}

type Props = {
  businessId: string;
  /** What is shown: one charge's, or one item's. */
  discussions: readonly TabbedDiscussion[];
  /** Names what the discussions are on, for the empty tabs: "this charge", "this item". */
  scope: string;
  tab: DiscussionsTab;
  onTabChange: (tab: DiscussionsTab) => void;
  onReply: (input: ReplyToDiscussionInput) => Promise<boolean>;
  actions: DiscussionActions;
};

/** "Open" lists the open issues; "All" lists every discussion, open issues first. */
export function DiscussionTabs({
  businessId,
  discussions,
  scope,
  tab,
  onTabChange,
  onReply,
  actions,
}: Props): ReactElement {
  const open = discussions.filter(discussion => discussion.isOpen);
  // Open issues first; the rest in the server's order, oldest first.
  const all = [...open, ...discussions.filter(discussion => !discussion.isOpen)];
  return (
    <Tabs value={tab} onValueChange={value => onTabChange(value as DiscussionsTab)}>
      <TabsList>
        <TabsTrigger value="open">{t('Open ({count})', { count: open.length })}</TabsTrigger>
        <TabsTrigger value="all">{t('All ({count})', { count: all.length })}</TabsTrigger>
      </TabsList>
      <TabsContent value="open">
        <DiscussionList
          businessId={businessId}
          discussions={open}
          empty={t('No open issues on {scope}.', { scope })}
          onReply={onReply}
          actions={actions}
        />
      </TabsContent>
      <TabsContent value="all">
        <DiscussionList
          businessId={businessId}
          discussions={all}
          empty={t('No discussions on {scope}.', { scope })}
          onReply={onReply}
          actions={actions}
        />
      </TabsContent>
    </Tabs>
  );
}
