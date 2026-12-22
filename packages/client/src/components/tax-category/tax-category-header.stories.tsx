import { RelayEnvironmentProvider } from 'react-relay';
import {
  createOperationDescriptor,
  Environment,
  Network,
  RecordSource,
  Store,
} from 'relay-runtime';
import type { Meta, StoryObj } from '@storybook/react-vite';
import type {
  TaxCategoryHeader_taxCategory$data,
  TaxCategoryHeader_taxCategory$key,
} from '../../relay/__generated__/TaxCategoryHeader_taxCategory.graphql.js';
import taxCategoryQuery from '../../relay/__generated__/TaxCategoryQuery.graphql.js';
import { getDataID } from '../../relay/environment.js';
import { TaxCategoryHeader } from './tax-category-header.js';

type TaxCategoryFields = Omit<TaxCategoryHeader_taxCategory$data, ' $fragmentType'>;

const taxCategory: TaxCategoryFields = {
  id: '2f4c1c1e-7a4b-4a53-9a43-5d1c5e0c9b11',
  name: 'Office supplies',
  createdAt: '2022-01-10T12:00:00.000Z',
  isActive: true,
  taxExcluded: false,
  revalueAtYearEnd: false,
  irsCode: 2300,
  sortCode: { id: 'sort-code-1', key: 880, name: 'Supplies', defaultIrsCode: 2400 },
};

/** The environment each story's header reads from, by the key the story hands it. */
const environments = new WeakMap<object, Environment>();

/**
 * The header reads its fragment from a Relay store. Each story gets a store of its own holding the
 * category, written there as the page query would, and the key the page would hand the header.
 */
function stored(fields: Partial<TaxCategoryFields>): TaxCategoryHeader_taxCategory$key {
  const data = { ...taxCategory, ...fields };
  const environment = new Environment({
    getDataID,
    network: Network.create(() => {
      throw new Error('A story does not fetch');
    }),
    store: new Store(new RecordSource()),
  });
  const operation = createOperationDescriptor(taxCategoryQuery, { taxCategoryId: data.id });
  environment.commitPayload(operation, {
    financialEntity: { __typename: 'TaxCategory', ...data, ownerId: null, businesses: [] },
  });
  const key = {
    __id: data.id,
    __fragments: { TaxCategoryHeader_taxCategory: {} },
    __fragmentOwner: operation.request,
  } as unknown as TaxCategoryHeader_taxCategory$key;
  environments.set(key, environment);
  return key;
}

const meta = {
  title: 'Tax category/TaxCategoryHeader',
  component: TaxCategoryHeader,
  parameters: { layout: 'fullscreen' },
  decorators: [
    // The header is sticky, so give it a page to stick to
    Story => (
      <div className="min-h-32 bg-background">
        <Story />
      </div>
    ),
    (Story, { args }) => (
      <RelayEnvironmentProvider environment={environments.get(args.taxCategory)!}>
        <Story />
      </RelayEnvironmentProvider>
    ),
  ],
  args: { taxCategory: stored({}) },
} satisfies Meta<typeof TaxCategoryHeader>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Active: Story = {};

export const InactiveAndTaxExcluded: Story = {
  args: { taxCategory: stored({ isActive: false, taxExcluded: true }) },
};

export const NoSortCodeOrIrsCode: Story = {
  args: { taxCategory: stored({ sortCode: null, irsCode: null }) },
};

export const IrsCodeDerivedFromSortCode: Story = {
  args: { taxCategory: stored({ irsCode: null }) },
};

export const RedundantIrsCodeOverride: Story = {
  args: { taxCategory: stored({ irsCode: 2400 }) },
};
