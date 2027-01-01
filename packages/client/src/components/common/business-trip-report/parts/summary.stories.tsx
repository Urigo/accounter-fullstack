import type { Meta, StoryObj } from '@storybook/react-vite';
import type { BusinessTripReportSummaryFieldsFragmentDoc } from '../../../../gql/graphql.js';
import type { FragmentType } from '../../../../gql/index.js';
import { Summary } from './summary.js';

const usd = (raw: number) => ({ raw, currency: 'USD' });
const ils = (raw: number) => ({ raw, currency: 'ILS' });

const ROWS = [
  {
    type: 'FLIGHT',
    totalForeignCurrency: usd(-2400),
    totalLocalCurrency: ils(-8880),
    taxableForeignCurrency: usd(-2400),
    taxableLocalCurrency: ils(-8880),
    maxTaxableForeignCurrency: usd(-2400),
    excessExpenditure: ils(0),
  },
  {
    type: 'ACCOMMODATION',
    quantity: 4,
    totalForeignCurrency: usd(-1800),
    totalLocalCurrency: ils(-6660),
    taxableForeignCurrency: usd(-1460),
    taxableLocalCurrency: ils(-5402),
    maxTaxableForeignCurrency: usd(-1460),
    excessExpenditure: ils(1258),
  },
  {
    type: 'TRAVEL_AND_SUBSISTENCE',
    quantity: 5,
    totalForeignCurrency: usd(-960),
    totalLocalCurrency: ils(-3552),
    taxableForeignCurrency: usd(-510),
    taxableLocalCurrency: ils(-1887),
    maxTaxableForeignCurrency: usd(-510),
    excessExpenditure: ils(1665),
  },
];

/** `getFragmentData` is identity at runtime, so a plain object stands in for the fragment. */
function trip({
  errors,
  loading,
}: {
  errors?: string[];
  loading?: boolean;
}): FragmentType<typeof BusinessTripReportSummaryFieldsFragmentDoc> {
  return {
    id: 'trip-1',
    kind: 'BUSINESS',
    summary: loading
      ? null
      : {
          errors: errors ?? null,
          rows: ROWS,
        },
  } as unknown as FragmentType<typeof BusinessTripReportSummaryFieldsFragmentDoc>;
}

/**
 * The summary table, and the panel of what is still missing above it.
 *
 * Wrapped in a harness because `Summary`'s own `Props` type is not exported, so a
 * `Meta<typeof Summary>` cannot name it.
 */
function Harness({ errors, loading = false }: { errors?: string[]; loading?: boolean }) {
  return (
    <div className="p-4">
      <Summary data={trip({ errors, loading })} />
    </div>
  );
}

const meta = {
  title: 'BusinessTripReport/Summary',
  component: Harness,
} satisfies Meta<typeof Harness>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = { args: {} };

/** What the server could not compute is listed above the table. */
export const WithErrors: Story = {
  args: {
    errors: [
      'Flight expense 8f2c has no attendees',
      'Accommodation expense 1a90 is missing a country',
    ],
  },
};

/** The deferred fragment has not resolved yet. */
export const Loading: Story = { args: { loading: true } };
