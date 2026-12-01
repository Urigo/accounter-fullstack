import { MemoryRouter } from 'react-router-dom';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { BusinessesSection } from './businesses-section.js';

const meta = {
  title: 'Tax category/BusinessesSection',
  component: BusinessesSection,
  decorators: [
    Story => (
      <MemoryRouter>
        <div className="max-w-3xl p-4">
          <Story />
        </div>
      </MemoryRouter>
    ),
  ],
  args: {
    taxCategoryId: '2f4c1c1e-7a4b-4a53-9a43-5d1c5e0c9b11',
    businesses: [
      { id: 'business-1', name: 'Acme Ltd' },
      { id: 'business-2', name: 'Globex Corporation' },
      { id: 'business-3', name: 'Initech' },
    ],
  },
} satisfies Meta<typeof BusinessesSection>;

export default meta;
type Story = StoryObj<typeof meta>;

export const SeveralBusinesses: Story = {};

export const NoBusinesses: Story = { args: { businesses: [] } };
