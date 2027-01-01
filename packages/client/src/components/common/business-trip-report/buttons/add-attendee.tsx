import { useState, type ReactElement } from 'react';
import { Plus } from 'lucide-react';
import type { TimelessDateString } from '../../../../helpers/dates.js';
import { t } from '../../../../i18n/index.js';
import { Button } from '../../../ui/button.js';
import { Tooltip } from '../../index.js';
import { AttendeeDialog } from './attendee-dialog.js';

export function AddAttendee({
  businessTripId,
  tripDates,
  onAdd,
}: {
  businessTripId: string;
  tripDates?: { from: TimelessDateString | null; to: TimelessDateString | null };
  onAdd?: () => void;
}): ReactElement {
  const [opened, setOpened] = useState(false);

  return (
    <>
      <Tooltip asChild content={t('Add Attendee')}>
        <Button
          variant="outline"
          size="icon"
          aria-label={t('Add Attendee')}
          onClick={event => {
            event.stopPropagation();
            setOpened(true);
          }}
          className="size-7.5"
        >
          <Plus className="size-5" />
        </Button>
      </Tooltip>
      {opened && (
        <AttendeeDialog
          businessTripId={businessTripId}
          tripDates={tripDates}
          onClose={() => setOpened(false)}
          onSaved={() => onAdd?.()}
        />
      )}
    </>
  );
}
