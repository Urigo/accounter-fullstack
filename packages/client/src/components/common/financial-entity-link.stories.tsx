import type { Meta, StoryObj } from '@storybook/react-vite';
import { FinancialEntityLink } from './financial-entity-link.js';

/**
 * The link sits inside the shared preview's `MemoryRouter`, so the hrefs are real but clicking one
 * only opens a new tab on the story host. Hover a link to read its target.
 */
const meta = {
  title: 'Common/FinancialEntityLink',
  component: FinancialEntityLink,
  parameters: { layout: 'centered' },
} satisfies Meta<typeof FinancialEntityLink>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A business links to `/businesses/:id`. */
export const Business: Story = {
  args: { entity: { id: 'business-1', __typename: 'LtdFinancialEntity', name: 'Acme Ltd.' } },
};

/** A tax category links to `/tax-categories/:id`. */
export const TaxCategory: Story = {
  args: { entity: { id: 'tax-category-1', __typename: 'TaxCategory', name: 'Office expenses' } },
};

/** A query that did not select the type still links, to the business page, which redirects. */
export const UnknownType: Story = {
  args: { entity: { id: 'entity-1', __typename: undefined, name: 'Unknown entity' } },
};

/** `children` replace the name, `className` is merged into the base classes. */
export const CustomChildren: Story = {
  args: {
    entity: { id: 'business-1', __typename: 'LtdFinancialEntity', name: 'Acme Ltd.' },
    className: 'text-sm font-normal underline',
    children: 'Open Acme in the business page',
  },
};

/** `newTab={false}` drops `target` and `rel`, for a link that navigates in place. */
export const SameTab: Story = {
  args: {
    entity: { id: 'tax-category-1', __typename: 'TaxCategory', name: 'Office expenses' },
    newTab: false,
  },
};

/** A long name, as in a table cell: the link wraps with its container instead of overflowing. */
export const LongName: Story = {
  args: {
    entity: {
      id: 'business-2',
      __typename: 'LtdFinancialEntity',
      name: 'The International Association of Extraordinarily Long Counterparty Names Ltd.',
    },
  },
  decorators: [
    Story => (
      <div className="w-56 whitespace-normal">
        <Story />
      </div>
    ),
  ],
};
