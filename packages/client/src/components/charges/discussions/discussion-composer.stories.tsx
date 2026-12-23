import type { Meta, StoryObj } from '@storybook/react-vite';
import { DiscussionComposer } from './discussion-composer.js';
import { DiscussionReplyBox } from './discussion-reply-box.js';

const BUSINESS_ID = '0193a1b2-0000-7000-8000-0000000000b1';
const CHARGE_ID = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';

const meta = {
  title: 'Charges/Discussions/DiscussionComposer',
  component: DiscussionComposer,
  args: {
    businessId: BUSINESS_ID,
    items: [
      { key: 'charge', label: 'The charge', item: { chargeId: CHARGE_ID } },
      {
        key: 'document:document-1',
        label: 'Tax Invoice 1042 · 2026-03-01',
        item: { documentId: 'document-1' },
      },
      {
        key: 'transaction:transaction-1',
        label: 'Transaction · 2026-03-03 · -1,000.00 ₪ · Bank transfer',
        item: { transactionId: 'transaction-1' },
      },
    ],
    onStart: async () => true,
  },
  decorators: [
    Story => (
      <div className="max-w-xl">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof DiscussionComposer>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Composer: Story = {};

export const OnlyTheCharge: Story = {
  args: {
    items: [{ key: 'charge', label: 'The charge', item: { chargeId: CHARGE_ID } }],
  },
};

export const ReplyBox: Story = {
  render: () => (
    <DiscussionReplyBox
      businessId={BUSINESS_ID}
      discussionId="discussion-1"
      onReply={async () => true}
    />
  ),
};
