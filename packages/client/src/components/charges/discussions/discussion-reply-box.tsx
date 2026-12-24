import type { ReactElement } from 'react';
import type { ReplyToDiscussionInput } from '../../../gql/schema-types.js';
import { t } from '../../../i18n/index.js';
import { DiscussionDraftForm } from './discussion-draft-form.js';

type Props = {
  /** The business of the discussion: whose members `@` offers to mention. */
  businessId: string;
  /** The discussion the reply goes to. */
  discussionId: string;
  /** Adds the reply. Resolves to whether it was added: the text is cleared then. */
  onReply: (input: ReplyToDiscussionInput) => Promise<boolean>;
};

/** The reply box under a discussion (W3, W4). A reply does not reopen a resolved issue. */
export function DiscussionReplyBox({ businessId, discussionId, onReply }: Props): ReactElement {
  return (
    <DiscussionDraftForm
      businessId={businessId}
      label={t('Reply')}
      placeholder={t('Reply…')}
      submitLabel={t('Reply')}
      dataAttribute="data-discussion-reply"
      compact
      onSubmit={content => onReply({ discussionId, content })}
    />
  );
}
