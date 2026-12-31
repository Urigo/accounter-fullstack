// @vitest-environment happy-dom

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clickOn } from '../../../test-utils/forms.js';
import { renderWithRouter } from '../../../test-utils/render-with-router.js';
import { BusinessTrip } from '../business-trip.js';

const { useQuery, readAgain } = vi.hoisted(() => ({ useQuery: vi.fn(), readAgain: vi.fn() }));
vi.mock('urql', async importOriginal => ({ ...(await importOriginal<object>()), useQuery }));
vi.mock('../editable-business-trip.js', () => ({
  EditableBusinessTrip: ({ onChange }: { onChange?: () => void }) => (
    <button onClick={onChange}>Save</button>
  ),
}));

const BERLIN = { businessTrip: { id: 'berlin', name: 'Berlin fair' } };

function show(answer: object): HTMLElement {
  useQuery.mockReturnValue([{ fetching: false, ...answer }, readAgain]);
  return renderWithRouter(<BusinessTrip businessTripId="berlin" />).container;
}

describe('the page of a trip', () => {
  beforeEach(() => readAgain.mockClear());

  it('shows the trip, and reads its title again when something was saved', async () => {
    const container = show({ data: BERLIN });
    expect(container.textContent).toContain('Business Trip: Berlin fair');
    await clickOn(container, 'Save');
    expect(readAgain).toHaveBeenCalled();
  });

  it('keeps the trip on the screen while it is read again, but not another one', () => {
    expect(show({ fetching: true, data: BERLIN }).textContent).toContain('Berlin fair');
    const other = { businessTrip: { id: 'athens', name: 'Athens fair' } };
    expect(show({ fetching: true, data: other }).textContent).not.toContain('Athens fair');
  });

  it('keeps the trip on the screen when reading it again fails', () => {
    useQuery.mockReturnValue([{ fetching: false, data: BERLIN }, readAgain]);
    const { container, rerender } = renderWithRouter(<BusinessTrip businessTripId="berlin" />);
    useQuery.mockReturnValue([{ fetching: false, error: new Error('No connection') }, readAgain]);
    rerender(<BusinessTrip businessTripId="berlin" />);
    expect(container.textContent).toContain('Business Trip: Berlin fair');
    // another trip that cannot be read is not shown as this one
    rerender(<BusinessTrip businessTripId="athens" />);
    expect(container.textContent).not.toContain('Berlin fair');
    expect(container.textContent).toContain('No connection');
  });

  it('says why it could not be loaded', () => {
    const { textContent } = show({ error: new Error('No access to this business') });
    expect(textContent).toContain('Could not load the trip');
    expect(textContent).toContain('No access to this business');
  });

  it('says when there is no such trip', () => {
    expect(show({ data: { businessTrip: null } }).textContent).toContain('There is no such trip.');
  });
});
