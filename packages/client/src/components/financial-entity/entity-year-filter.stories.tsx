import { useState, type ReactElement } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { EntityYearFilter } from './entity-year-filter.js';
import type { EntityYear } from './use-entity-year.js';

/** Driven by real state, so picking a year and toggling "All years" actually work */
function Harness({
  initial,
  minYear,
  maxYear,
}: {
  initial: EntityYear;
  minYear?: number;
  maxYear?: number;
}): ReactElement {
  const [year, setYear] = useState<EntityYear>(initial);
  return (
    <div className="p-6">
      <EntityYearFilter year={year} onChange={setYear} minYear={minYear} maxYear={maxYear} />
    </div>
  );
}

const meta = {
  title: 'Financial entity/EntityYearFilter',
  component: EntityYearFilter,
  parameters: { layout: 'centered' },
} satisfies Meta<typeof EntityYearFilter>;

export default meta;
type Story = StoryObj<typeof meta>;

const currentYear = new Date().getFullYear();

/**
 * A tax category's ledger starts on the current year. The picker offers the business's years: here
 * it started using Accounter in 2020.
 */
export const YearSelected: Story = {
  args: { year: currentYear, onChange: () => {}, minYear: 2020, maxYear: currentYear },
  render: args => <Harness initial={currentYear} minYear={args.minYear} maxYear={args.maxYear} />,
};

/** A business's ledger starts on every year: the picker is empty and the toggle is pressed */
export const AllYears: Story = {
  args: { year: 'all', onChange: () => {}, minYear: 2020, maxYear: currentYear },
  render: args => <Harness initial="all" minYear={args.minYear} maxYear={args.maxYear} />,
};

/** A view of the future, such as depreciation, widens `maxYear` past the current year */
export const FutureYears: Story = {
  args: { year: currentYear, onChange: () => {}, minYear: 2020, maxYear: currentYear + 5 },
  render: args => <Harness initial={currentYear} minYear={args.minYear} maxYear={args.maxYear} />,
};
