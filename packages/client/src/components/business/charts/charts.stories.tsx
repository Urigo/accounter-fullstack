import type { Meta, StoryObj } from '@storybook/react-vite';
import { Currency } from '../../../gql/graphql.js';
import { SecurityPriceChart } from '../../securities/security-price-chart.js';
import { priceHistory } from '../../securities/security-price-points.js';
import { BusinessCategoriesChart } from './categories-chart.js';
import { compareContracted, paymentTimes, type BillingDocument } from './client-billing.js';
import { ClientContractedChart } from './contracted-chart.js';
import type { ChargedLines } from './ledger-totals.js';
import { ClientPaymentTimesChart } from './payment-times-chart.js';
import { BusinessYearlyChart } from './yearly-chart.js';

const meta = { title: 'Business/Charts' } satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

// Invented amounts
const TODAY = '2026-08-20';
const months = (year: number) =>
  Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`);
const CATEGORIES = ['Hosting', 'Software', 'Consulting', 'Travel', 'Training', 'Gifts', 'Office'];

const supplier: ChargedLines = {
  chargedBy: 'THEM',
  lines: [2022, 2023, 2024, 2025, 2026].flatMap(year =>
    months(year)
      .filter(month => month <= TODAY.slice(0, 7))
      .flatMap((month, i) =>
        CATEGORIES.map((name, rank) => ({
          date: `${month}-05`,
          amount:
            name === 'Travel' && year === 2024
              ? -300
              : Math.round((3000 + (year - 2022) * 700 + (i % 4) * 500) / (rank + 1)),
          category: { id: name, name },
        })),
      ),
  ),
};

export const YearOverYear: Story = {
  render: () => <BusinessYearlyChart charged={supplier} currency={Currency.Ils} today={TODAY} />,
};

export const ByTaxCategory: Story = {
  render: () => <BusinessCategoriesChart charged={supplier} currency={Currency.Ils} />,
};

const invoice = (
  month: string,
  paidAfter: number | null,
  documentType = 'INVOICE',
): BillingDocument => {
  const date = `${month}-01`;
  return {
    id: month,
    documentType,
    date,
    amount: { raw: 2000, currency: 'USD' },
    creditor: { id: 'owner' },
    debtor: { id: 'client' },
    charge: {
      id: month,
      transactions:
        paidAfter === null
          ? []
          : [
              {
                id: month,
                eventDate: new Date(Date.parse(date) + paidAfter * 86_400_000)
                  .toISOString()
                  .slice(0, 10),
                amount: { raw: 2000 },
              },
            ],
    },
  };
};
/** One month not billed, two bills not paid. */
const documents = [...months(2025), ...months(2026)]
  .filter(month => month <= TODAY.slice(0, 7) && month !== '2026-04')
  .map((month, i, all) => invoice(month, i >= all.length - 2 ? null : [32, 45, 12, -3, 60][i % 5]));

export const ContractedAndInvoiced: Story = {
  render: () => {
    const [comparison] = compareContracted({
      contracts: [
        {
          startDate: '2025-07-01',
          endDate: '2026-12-31',
          amount: { raw: 2000, currency: 'USD' },
          billingCycle: 'MONTHLY',
          isActive: true,
        },
      ],
      documents,
      clientId: 'client',
      today: TODAY,
    });
    return <ClientContractedChart comparison={comparison} currentMonth={TODAY.slice(0, 7)} />;
  },
};

export const DaysToPay: Story = {
  render: () => <ClientPaymentTimesChart times={paymentTimes(documents, 'client', TODAY)} />,
};

const trade = (tradeType: string, tradeDate: string, quantity: number, price: number) => ({
  tradeType,
  tradeDate,
  quantity,
  tradeGrossValue: { raw: quantity * price, currency: 'USD' },
});

export const SecurityPrice: Story = {
  render: () => (
    <SecurityPriceChart
      history={priceHistory({
        marketPrices: Array.from({ length: 400 }, (_, i) => ({
          date: new Date(Date.UTC(2025, 6, 1 + i)).toISOString().slice(0, 10),
          securityKey: '1',
          unitPrice: { raw: 100 + i / 8 + 9 * Math.sin(i / 25), currency: 'USD' },
        })),
        enteredPrices: [],
        trades: [
          trade('BUY', '2025-07-20', 40, 107),
          trade('BUY', '2025-11-10', 25, 113),
          trade('SELL', '2026-04-15', 30, 133),
        ],
      })!}
      costPerUnit={110.8}
    />
  ),
};
