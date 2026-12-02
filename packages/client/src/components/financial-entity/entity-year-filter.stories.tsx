import { useState, type ReactElement } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { EntityYearFilter } from './entity-year-filter.js';
import type { EntityYear } from './use-entity-year.js';

/** Driven by real state, so picking a year and toggling "All years" actually work */
function Harness({ initial }: { initial: EntityYear }): ReactElement {
  const [year, setYear] = useState<EntityYear>(initial);
  return (
    <div className="p-6">
      <EntityYearFilter year={year} onChange={setYear} />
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

/** A tax category's ledger starts on the current year */
export const YearSelected: Story = {
  args: { year: 2025, onChange: () => {} },
  render: () => <Harness initial={2025} />,
};

/** A business's ledger starts on every year: the picker is empty and the toggle is pressed */
export const AllYears: Story = {
  args: { year: 'all', onChange: () => {} },
  render: () => <Harness initial="all" />,
};
