import { ArrowDown01, Building2 } from 'lucide-react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { EntityPageHeader } from './entity-page-header.js';

const meta = {
  title: 'Financial entity/EntityPageHeader',
  component: EntityPageHeader,
  parameters: { layout: 'fullscreen' },
  args: {
    icon: Building2,
    title: 'Acme Ltd',
  },
} satisfies Meta<typeof EntityPageHeader>;

export default meta;
type Story = StoryObj<typeof meta>;

/** What the business page shows for a client that is also an admin entity */
export const BusinessLike: Story = {
  args: {
    badges: [
      { label: 'Active', variant: 'secondary' },
      { label: 'Admin', variant: 'outline' },
      { label: 'Client', variant: 'outline' },
    ],
    subtitle: 'Business ID: 2f4c1c1e-7a4b-4a53-9a43-5d1c5e0c9b11',
    facts: [
      { label: 'Tax ID', value: '515151515' },
      { label: 'Since', value: 'Mar 2023' },
    ],
  },
};

/** A tax category: sort code and IRS code, and an em dash for the missing IRS code */
export const TaxCategoryLike: Story = {
  args: {
    icon: ArrowDown01,
    title: 'Office supplies',
    badges: [
      { label: 'Tax category', variant: 'outline' },
      { label: 'Inactive', variant: 'destructive' },
      { label: 'Tax excluded', variant: 'outline' },
    ],
    subtitle: 'Tax category ID: 7b0e5f3a-2c1d-4e8a-9f60-3a5d8c1b2e47',
    facts: [
      { label: 'Sort code', value: '123 — Expenses' },
      { label: 'IRS code', value: '—' },
      { label: 'Since', value: 'Jan 2022' },
    ],
  },
};

/** In a narrow container the title wraps onto several lines and the header grows to hold them */
export const LongTitle: Story = {
  decorators: [
    Story => (
      <div className="max-w-md">
        <Story />
      </div>
    ),
  ],
  args: {
    title:
      'The International Association of Extremely Long Business Names and Their Many Subsidiaries Ltd',
    badges: [
      { label: 'Active', variant: 'secondary' },
      { label: 'Client', variant: 'outline' },
    ],
    subtitle: 'Business ID: 2f4c1c1e-7a4b-4a53-9a43-5d1c5e0c9b11',
    facts: [{ label: 'Since', value: 'Mar 2023' }],
  },
};

/** Only a title: no badges, subtitle or facts */
export const Minimal: Story = {};

/** Badges and a subtitle, but no facts block */
export const NoFacts: Story = {
  args: {
    badges: [{ label: 'Active', variant: 'secondary' }],
    subtitle: 'Business ID: 2f4c1c1e-7a4b-4a53-9a43-5d1c5e0c9b11',
  },
};
