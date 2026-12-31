// @vitest-environment happy-dom

import { describe, expect, it, vi } from 'vitest';
import { renderWithRouter } from '../../../test-utils/render-with-router.js';
import { BusinessTrips } from '../index.js';

const { useQuery } = vi.hoisted(() => ({ useQuery: vi.fn() }));
vi.mock('urql', async importOriginal => ({ ...(await importOriginal<object>()), useQuery }));
vi.mock('../business-trips-row.js', () => ({
  BusinessTripsRow: ({ data }: { data: { name: string } }) => <p>{data.name}</p>,
}));

const TRIPS = {
  allBusinessTrips: [
    { id: 'berlin', name: 'Berlin fair', dates: null, attendees: [] },
    { id: 'athens', name: 'Athens fair', dates: null, attendees: [] },
  ],
};
const FAILED = { fetching: false, error: new Error('No connection') };

const answer = (state: object) => useQuery.mockReturnValue([{ fetching: false, ...state }, vi.fn()]);

describe('the list of business trips', () => {
  it('says why it could not be loaded', () => {
    answer(FAILED);
    const { container } = renderWithRouter(<BusinessTrips />);
    expect(container.textContent).toContain('Could not load the business trips');
    expect(container.textContent).toContain('No connection');
    expect(container.textContent).not.toContain('No business trips yet');
  });

  it('keeps the trips on the screen when reading them again fails', () => {
    answer({ data: TRIPS });
    const { container, rerender } = renderWithRouter(<BusinessTrips />);
    expect(container.textContent).toContain('Berlin fair');
    expect(container.textContent).not.toContain('Could not load');

    answer(FAILED);
    rerender(<BusinessTrips />);
    expect(container.textContent).toContain('Berlin fair');
    expect(container.textContent).toContain('Athens fair');
    expect(container.textContent).toContain('Could not load the business trips');
  });
});
