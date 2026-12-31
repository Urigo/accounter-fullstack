import { useCallback, type ReactElement } from 'react';
import { Trash } from 'lucide-react';
import { useDeleteBusinessTripAttendee } from '../../../../hooks/use-delete-business-trip-attendee.js';
import { t } from '../../../../i18n/index.js';
import { Button } from '../../../ui/button.js';
import { Tooltip } from '../../index.js';
import { ConfirmationModal } from '../../modals/confirmation-modal.js';

export function DeleteAttendee(props: {
  businessTripId: string;
  attendeeId: string;
  onDelete?: () => void;
}): ReactElement {
  const { fetching, deleteBusinessTripAttendee } = useDeleteBusinessTripAttendee();

  const onExecute = useCallback(() => {
    deleteBusinessTripAttendee({
      fields: {
        businessTripId: props.businessTripId,
        attendeeId: props.attendeeId,
      },
    }).then(() => {
      props.onDelete?.();
    });
  }, [props, deleteBusinessTripAttendee]);

  return (
    <Tooltip content={t('Remove Attendee')}>
      <ConfirmationModal
        onConfirm={onExecute}
        title={t('Are you sure you want to remove attendee?')}
      >
        <Button
          aria-label={t('Remove Attendee')}
          variant="outline"
          size="icon"
          className="size-7.5 text-red-500"
          disabled={fetching}
        >
          <Trash className="size-5" />
        </Button>
      </ConfirmationModal>
    </Tooltip>
  );
}
