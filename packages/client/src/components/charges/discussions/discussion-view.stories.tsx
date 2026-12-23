import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  DiscussionContentState,
  DiscussionKind,
  DiscussionViewFieldsFragmentDoc,
  type DiscussionViewFieldsFragment,
} from '../../../gql/graphql.js';
import { makeFragmentData } from '../../../gql/index.js';
import {
  discussion,
  discussionMessage,
  FORMER_MEMBER,
  MEMBER_ONE,
  MEMBER_TWO,
  ON_INVOICE,
  ON_TRANSACTION,
} from './__tests__/discussion-fixtures.js';
import { DiscussionView } from './discussion-view.js';

const data = (fields: DiscussionViewFieldsFragment) =>
  makeFragmentData(fields, DiscussionViewFieldsFragmentDoc);

const meta = {
  title: 'Charges/Discussions/DiscussionView',
  component: DiscussionView,
  decorators: [
    Story => (
      <div className="max-w-2xl">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof DiscussionView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const OpenIssueOnAnInvoice: Story = {
  args: {
    data: data(
      discussion('open-issue', {
        ...ON_INVOICE,
        messages: [
          discussionMessage('m1', {
            content: `@[${MEMBER_TWO.name}](user:${MEMBER_TWO.userId}) the invoice total is higher than the payment. Is a credit note coming?`,
          }),
          discussionMessage('m2', {
            author: MEMBER_TWO,
            content: 'Asked the supplier, see https://example.com/thread/42',
            createdAt: '2026-03-02T11:30:00.000Z' as unknown as Date,
            editedAt: '2026-03-02T11:45:00.000Z' as unknown as Date,
          }),
        ],
      }),
    ),
  },
};

export const ResolvedIssueOnATransaction: Story = {
  args: {
    data: data(
      discussion('resolved-issue', {
        ...ON_TRANSACTION,
        isOpen: false,
        resolvedAt: '2026-03-05T08:00:00.000Z' as unknown as Date,
        resolvedBy: FORMER_MEMBER,
        messages: [
          discussionMessage('m1', { content: 'Which supplier is this transfer to?' }),
          discussionMessage('m2', {
            author: FORMER_MEMBER,
            content: 'The office cleaning service, monthly.',
          }),
        ],
      }),
    ),
  },
};

export const NoteFromADeletedDocument: Story = {
  args: {
    data: data(
      discussion('note', {
        kind: DiscussionKind.Note,
        isOpen: false,
        removedItemLabel: 'Receipt 77 of 2026-02-01',
        messages: [discussionMessage('m1', { content: 'Paid in cash at the counter.' })],
      }),
    ),
  },
};

export const AssistantAndRemovedMessages: Story = {
  args: {
    data: data(
      discussion('assistant', {
        messages: [
          discussionMessage('m1', {
            content: null,
            contentState: DiscussionContentState.Removed,
            removedAt: '2026-03-02T10:00:00.000Z' as unknown as Date,
          }),
          discussionMessage('m2', {
            author: MEMBER_ONE,
            byAssistant: true,
            content: 'Matched this payment to invoice 1042 by amount and date.',
          }),
          discussionMessage('m3', {
            author: MEMBER_TWO,
            byAssistant: true,
            content: null,
            contentState: DiscussionContentState.Withheld,
          }),
        ],
      }),
    ),
  },
};
