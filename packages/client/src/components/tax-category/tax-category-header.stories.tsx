import type { Meta, StoryObj } from '@storybook/react-vite';
import { TaxCategoryHeaderFragmentDoc } from '../../gql/graphql.js';
import { makeFragmentData } from '../../gql/index.js';
import { TaxCategoryHeader } from './tax-category-header.js';

const taxCategory = {
  __typename: 'TaxCategory' as const,
  id: '2f4c1c1e-7a4b-4a53-9a43-5d1c5e0c9b11',
  name: 'Office supplies',
  createdAt: new Date(2022, 0, 10),
  isActive: true,
  taxExcluded: false,
  revalueAtYearEnd: false,
  irsCode: 2300,
  sortCode: { id: 'sort-code-1', key: 880, name: 'Supplies', defaultIrsCode: 2400 },
};

const meta = {
  title: 'Tax category/TaxCategoryHeader',
  component: TaxCategoryHeader,
  parameters: { layout: 'fullscreen' },
  // The header is sticky, so give it a page to stick to
  decorators: [
    Story => (
      <div className="min-h-32 bg-background">
        <Story />
      </div>
    ),
  ],
  args: { data: makeFragmentData(taxCategory, TaxCategoryHeaderFragmentDoc) },
} satisfies Meta<typeof TaxCategoryHeader>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Active: Story = {};

export const InactiveAndTaxExcluded: Story = {
  args: {
    data: makeFragmentData(
      { ...taxCategory, isActive: false, taxExcluded: true },
      TaxCategoryHeaderFragmentDoc,
    ),
  },
};

export const NoSortCodeOrIrsCode: Story = {
  args: {
    data: makeFragmentData(
      { ...taxCategory, sortCode: null, irsCode: null },
      TaxCategoryHeaderFragmentDoc,
    ),
  },
};

export const IrsCodeDerivedFromSortCode: Story = {
  args: {
    data: makeFragmentData({ ...taxCategory, irsCode: null }, TaxCategoryHeaderFragmentDoc),
  },
};

export const RedundantIrsCodeOverride: Story = {
  args: {
    data: makeFragmentData({ ...taxCategory, irsCode: 2400 }, TaxCategoryHeaderFragmentDoc),
  },
};
