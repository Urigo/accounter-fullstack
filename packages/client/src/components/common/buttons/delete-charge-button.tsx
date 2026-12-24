import type { Dispatch, ReactElement, SetStateAction } from 'react';
import { Trash } from 'lucide-react';
import { graphql } from 'react-relay';
import {
  discussionsLabel,
  discussionsWithOpenLabel,
  isDiscussionsChanged,
} from '../../../helpers/discussions-to-delete.js';
import { useDeleteCharge } from '../../../hooks/use-delete-charge.js';
import { useDeleteConfirmationState } from '../../../hooks/use-delete-confirmation-state.js';
import { t } from '../../../i18n/index.js';
import type { DeleteChargeButtonQuery } from '../../../relay/__generated__/DeleteChargeButtonQuery.graphql.js';
import { useFormQuery } from '../../../relay/form-query.js';
import { Button } from '../../ui/button.js';
import { ConfirmationModal } from '../index.js';

const deleteChargeButtonQuery = graphql`
  query DeleteChargeButtonQuery($chargeId: UUID!) {
    charge(chargeId: $chargeId) {
      id
      discussions {
        id
        isOpen
        onCharge {
          id
        }
      }
    }
  }
`;

interface Props {
  chargeId: string;
  /** Called once the charge was deleted */
  onDeleted?: () => void;
  /** Called when the delete failed; the failure was already reported */
  onFailed?: () => void;
  /**
   * Drive the confirmation from outside instead of from the built-in icon trigger. Hosts that
   * already have their own trigger (the charge actions menu) pass both, and no trigger is rendered.
   */
  open?: boolean;
  setOpen?: Dispatch<SetStateAction<boolean>>;
}

/**
 * Deletes a charge after confirming. A charge's own discussions go with it, so the confirmation
 * says how many and sends that number (`discussionsToDelete`); when the server finds another
 * number (someone wrote meanwhile), the confirmation shows it and asks again.
 */
export function DeleteChargeButton({
  chargeId,
  onDeleted,
  onFailed,
  open: externalOpen,
  setOpen: setExternalOpen,
}: Props): ReactElement {
  const { deleteCharge } = useDeleteCharge();
  const { open, setOpen, changed, askAgain } = useDeleteConfirmationState<number>(
    externalOpen,
    setExternalOpen,
  );

  // Counted when the dialog opens, never from a cache: the number has to be the current one.
  const { data, fetching, error } = useFormQuery<DeleteChargeButtonQuery>(
    deleteChargeButtonQuery,
    { chargeId },
    { pause: !open },
  );
  // `Charge.discussions` also lists those on its documents and transactions, which a delete does not
  // take (and which a charge that can be deleted does not have).
  const own = data?.charge.discussions.filter(discussion => discussion.onCharge);
  const counting = changed === null && (fetching || (!data && !error));
  const discussionsToDelete = changed ?? own?.length;

  function description(): string | undefined {
    if (changed !== null) {
      return changed === 0
        ? t('Its discussions changed meanwhile: it now has none.')
        : t(
            'Its discussions changed meanwhile: it now has {discussions}, which will be deleted with it, with all their messages.',
            { discussions: discussionsLabel(changed) },
          );
    }
    if (counting) {
      return t('Counting its discussions…');
    }
    if (!own) {
      return t(
        'Its discussions could not be counted. If it has any, you will be asked again before they are deleted.',
      );
    }
    if (own.length === 0) {
      return undefined;
    }
    const openIssues = own.filter(discussion => discussion.isOpen).length;
    return t('Its {discussions} will be deleted with it, with all their messages.', {
      discussions: discussionsWithOpenLabel(own.length, openIssues),
    });
  }

  function onConfirm(): void {
    deleteCharge({ chargeId, discussionsToDelete }).then(result => {
      if (isDiscussionsChanged(result)) {
        askAgain(result.discussionsChanged);
      } else if (result) {
        onDeleted?.();
      } else {
        onFailed?.();
      }
    });
  }

  return (
    <ConfirmationModal
      onConfirm={onConfirm}
      title={t('Are you sure you want to delete this charge?')}
      description={description()}
      confirmDisabled={counting}
      open={open}
      setOpen={setOpen}
    >
      {setExternalOpen ? undefined : (
        <Button className="size-7.5 text-red-500" variant="ghost" aria-label={t('Delete charge')}>
          <Trash className="size-5" />
        </Button>
      )}
    </ConfirmationModal>
  );
}
