import type { Meta, StoryObj } from '@storybook/react-vite';
import { BusinessBalanceChart } from './balance-chart.js';

const meta = {
  title: 'Business ledger/BusinessBalanceChart',
  component: BusinessBalanceChart,
} satisfies Meta<typeof BusinessBalanceChart>;

export default meta;
type Story = StoryObj<typeof meta>;

// Invented amounts
const movement = (invoiceDate: string, raw: number) => ({ invoiceDate, amount: { raw } });
const months = (year: number) =>
  Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`);

/** A supplier paid a month late: the balance is what is still owed to them. */
export const Supplier: Story = {
  args: {
    fromDate: '2025-01-01',
    toDate: '2025-12-31',
    openingBalance: 4200,
    movements: months(2025).flatMap((month, i) => [
      movement(`${month}-03`, 4200 + i * 350),
      movement(`${month}-10`, i === 7 ? 0 : -(4200 + Math.max(0, i - 1) * 350)),
    ]),
  },
};

/** A client that stopped paying: the balance is below zero. */
export const Client: Story = {
  args: {
    fromDate: '2025-01-01',
    toDate: '2025-12-31',
    openingBalance: 0,
    movements: months(2025).flatMap((month, i) => [
      movement(`${month}-01`, -18_000),
      movement(`${month}-25`, i < 8 ? 18_000 : 0),
    ]),
  },
};

/** A long history is drawn by quarter. */
export const AllYears: Story = {
  args: {
    openingBalance: 0,
    movements: [2020, 2021, 2022, 2023, 2024, 2025].flatMap(year =>
      months(year).flatMap((month, i) => [
        movement(`${month}-03`, 1000 + (year - 2020) * 400 + (i % 5) * 300),
        movement(`${month}-20`, -(1000 + (year - 2020) * 400 + (i % 4) * 300)),
      ]),
    ),
  },
};

/** Several businesses in scope: no opening balance, so no balance. */
export const NoOpeningBalance: Story = {
  args: { ...Supplier.args, openingBalance: null },
};

/** One month of movements, all paid. */
export const Settled: Story = {
  args: {
    openingBalance: 0,
    movements: [movement('2025-03-02', 900), movement('2025-03-20', -900)],
  },
};
