// @vitest-environment happy-dom

import { act } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fillIn } from '../../../../test-utils/forms.js';
import { renderWithRouter } from '../../../../test-utils/render-with-router.js';
import { AttendeeDialog, type TripAttendee } from '../buttons/attendee-dialog.js';

const { insert, update } = vi.hoisted(() => ({
  insert: vi.fn(async () => true),
  update: vi.fn(async () => true),
}));

vi.mock('../../../../hooks/use-insert-business-trip-attendee.js', () => ({
  useInsertBusinessTripAttendee: () => ({ fetching: false, insertBusinessTripAttendee: insert }),
}));
vi.mock('../../../../hooks/use-update-business-trip-attendee.js', () => ({
  useUpdateBusinessTripAttendee: () => ({ fetching: false, updateBusinessTripAttendee: update }),
}));
vi.mock('../../../../hooks/use-trip-people.js', () => ({
  useTripPeople: () => ({
    people: [{ value: 'maya', label: 'Maya Example', description: 'Employee' }],
    fetching: false,
  }),
}));

const maya: TripAttendee = {
  id: 'maya',
  name: 'Maya Example',
  arrivalDate: '2026-12-06',
  departureDate: '2026-12-10',
  jobTitle: 'Engineer',
  privateDays: 1,
  travelNumber: 'MayaE061226',
};

function show(attendee?: TripAttendee) {
  const onClose = vi.fn();
  const onSaved = vi.fn();
  renderWithRouter(
    <AttendeeDialog
      businessTripId="berlin"
      attendee={attendee}
      tripDates={{ from: '2026-12-06', to: '2026-12-10' }}
      onClose={onClose}
      onSaved={onSaved}
    />,
  );
  return { onClose, onSaved, dialog: document.body.querySelector('[role="dialog"]')! };
}

const valueOf = (dialog: Element, id: string) =>
  dialog.querySelector<HTMLInputElement>(`#${id}`)!.value;

describe('a traveller of a trip', () => {
  beforeEach(() => vi.clearAllMocks());

  it('starts with the dates of the trip, and is not added before somebody is chosen', async () => {
    const { dialog, onClose } = show();
    expect(valueOf(dialog, 'attendee-arrival')).toBe('2026-12-06');
    expect(valueOf(dialog, 'attendee-departure')).toBe('2026-12-10');
    expect(dialog.querySelector<HTMLButtonElement>('[type="submit"]')!.disabled).toBe(true);
    await act(async () => dialog.querySelector('form')!.requestSubmit());
    expect(insert).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('is changed, and an emptied text is cleared', async () => {
    const { dialog, onClose, onSaved } = show(maya);
    await fillIn(dialog, '#attendee-job-title', ' ');
    expect(update).toHaveBeenCalledWith({
      fields: {
        businessTripId: 'berlin',
        attendeeId: 'maya',
        arrivalDate: '2026-12-06',
        departureDate: '2026-12-10',
        privateDays: 1,
        jobTitle: '',
        travelNumber: 'MayaE061226',
      },
    });
    expect(onSaved).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it('cannot leave before arriving', async () => {
    const { dialog } = show(maya);
    await fillIn(dialog, '#attendee-departure', '2026-12-05');
    expect(dialog.textContent).toContain('The last day is before the first day');
    expect(update).not.toHaveBeenCalled();
  });
});
