import type { Meta, StoryObj } from '@storybook/react-vite';
import { DiscussionText } from './discussion-text.js';

const APP = 'https://app.example.com';
const CHARGE_ID = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
const USER_ID = '0193a1b2-0000-7000-8000-000000000001';

const meta = {
  title: 'Charges/Discussions/DiscussionText',
  component: DiscussionText,
  args: { appOrigin: APP },
  decorators: [
    Story => (
      <div className="max-w-xl text-sm">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof DiscussionText>;

export default meta;
type Story = StoryObj<typeof meta>;

export const PlainText: Story = {
  args: {
    text: 'The amount on the invoice does not match the payment.\nWaiting for a credit note from the supplier.',
  },
};

export const Links: Story = {
  args: {
    text: `Terms are at https://example.com/terms. Signed [the contract](https://example.com/contract.pdf), and it is the same deal as [last month](${APP}/charges/${CHARGE_ID}).`,
  },
};

export const Mentions: Story = {
  args: {
    text: `@[Member One](user:${USER_ID}) can you confirm the VAT rate here?`,
  },
};

export const UnsafeAddressesStayText: Story = {
  args: {
    text: '[click me](javascript:alert(1)) data:text/html,hi mailto:someone@example.com <b>not bold</b>',
  },
};
