import type { Meta, StoryObj } from '@storybook/react-vite';
import { LedgerTruncationNotice } from './ledger-truncation-notice.js';

const meta = {
  title: 'Financial entity/LedgerTruncationNotice',
  component: LedgerTruncationNotice,
  args: { limit: 10_000 },
  decorators: [
    Story => (
      <div className="max-w-2xl">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof LedgerTruncationNotice>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Shown when a ledger query returns exactly as many records as it asked for */
export const AtTheLimit: Story = {};
