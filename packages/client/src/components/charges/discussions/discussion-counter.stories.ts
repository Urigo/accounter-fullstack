import type { Meta, StoryObj } from '@storybook/react-vite';
import { DiscussionCounter } from './discussion-counter.js';

const meta = {
  title: 'Charges/Discussions/DiscussionCounter',
  component: DiscussionCounter,
} satisfies Meta<typeof DiscussionCounter>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Open issues: filled, with how many. */
export const OpenIssues: Story = { args: { summary: { total: 4, open: 2 } } };

/** Only notes and resolved issues: outlined, with no number. */
export const NotesAndResolved: Story = { args: { summary: { total: 3, open: 0 } } };

/** A counter on a document or transaction row opens the discussions on it. */
export const OpensItsItem: Story = { args: { summary: { total: 1, open: 1 }, onOpen: () => {} } };

/** No discussions: nothing is shown. */
export const None: Story = { args: { summary: { total: 0, open: 0 } } };
