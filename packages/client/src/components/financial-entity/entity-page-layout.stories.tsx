import { Building2, FileText, Notebook } from 'lucide-react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { EntityPageLayout, type EntityTab } from './entity-page-layout.js';

type Tab = 'details' | 'charges' | 'ledger';

const TABS: EntityTab<Tab>[] = [
  {
    value: 'details',
    label: 'Details',
    icon: Building2,
    content: <p className="text-sm">Details tab content</p>,
  },
  {
    value: 'charges',
    label: 'Charges',
    icon: FileText,
    content: <p className="text-sm">Charges tab content</p>,
  },
  {
    value: 'ledger',
    label: 'Ledger',
    icon: Notebook,
    content: <p className="text-sm">Ledger tab content</p>,
  },
];

const meta = {
  title: 'Financial entity/EntityPageLayout',
  component: EntityPageLayout<Tab>,
  parameters: { layout: 'fullscreen' },
  args: {
    header: (
      <header className="border-b px-6 py-4">
        <h1 className="text-xl font-semibold">Placeholder header</h1>
      </header>
    ),
    tabs: TABS,
    defaultTab: 'details',
  },
} satisfies Meta<typeof EntityPageLayout<Tab>>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** The charges tab has no trigger, but `?tab=charges` still shows its content. */
export const UnlistedTab: Story = {
  args: {
    tabs: TABS.map(tab => (tab.value === 'charges' ? { ...tab, listed: false } : tab)),
  },
  parameters: { router: { initialEntries: ['/?tab=charges'] } },
};

/** The initial tab comes from the URL. */
export const InitialTabFromUrl: Story = {
  parameters: { router: { initialEntries: ['/?tab=ledger'] } },
};
