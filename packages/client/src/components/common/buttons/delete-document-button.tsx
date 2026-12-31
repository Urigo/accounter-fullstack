import type { Dispatch, ReactElement, SetStateAction } from 'react';
import { Trash } from 'lucide-react';
import { graphql } from 'react-relay';
import {
  discussionsLabel,
  discussionsWithOpenLabel,
  isDiscussionsChanged,
} from '../../../helpers/discussions-to-delete.js';
import { useDeleteConfirmationState } from '../../../hooks/use-delete-confirmation-state.js';
import { useDeleteDocument } from '../../../hooks/use-delete-document.js';
import { t } from '../../../i18n/index.js';
import type { DeleteDocumentButtonQuery } from '../../../relay/__generated__/DeleteDocumentButtonQuery.graphql.js';
import { useFormQuery } from '../../../relay/form-query.js';
import { Button } from '../../ui/button.js';
import { ConfirmationModal } from '../index.js';

const deleteDocumentButtonQuery = graphql`
  query DeleteDocumentButtonQuery($documentId: UUID!) {
    documentById(documentId: $documentId) {
      id
      charge {
        id
      }
      discussionSummary {
        total
        open
      }
    }
  }
`;

interface Props {
  documentId: string;
  onChange: () => void;
  onDone?: () => void;
  /**
   * Called when deleting the document left its charge empty, so the server deleted the charge too.
   * The consumer should drop the charge instead of refetching it — `Query.charge` throws for a
   * deleted id, which would leave a stale "shadow charge" on screen.
   */
  onChargeDeleted?: (chargeId: string) => void;
  /**
   * Drive the confirmation from outside instead of from the built-in icon trigger. Hosts that
   * already have their own trigger (the documents table's actions menu, for instance) pass both
   * and no trigger button is rendered.
   */
  open?: boolean;
  setOpen?: Dispatch<SetStateAction<boolean>>;
}

/**
 * Deletes a document after confirming. Its discussions move to its charge; a document with no
 * charge takes them with it, so the confirmation says how many and sends that number
 * (`discussionsToDelete`). When the server finds another number (someone wrote meanwhile), the
 * confirmation shows it and asks again.
 */
export function DeleteDocumentButton({
  documentId,
  onChange,
  onDone,
  onChargeDeleted,
  open: externalOpen,
  setOpen: setExternalOpen,
}: Props): ReactElement {
  const { deleteDocument } = useDeleteDocument();
  const { open, setOpen, changed, askAgain } = useDeleteConfirmationState<number>(
    externalOpen,
    setExternalOpen,
  );

  // Counted when the dialog opens, never from a cache: the number has to be the current one.
  const { data, fetching, error } = useFormQuery<DeleteDocumentButtonQuery>(
    deleteDocumentButtonQuery,
    { documentId },
    { pause: !open },
  );
  const doc = data?.documentById;
  const counting = changed === null && (fetching || (!data && !error));
  // The server ignores the number for a document on a charge, whose discussions move to it. None is
  // sent for one, so that if it lost its charge meanwhile the server asks rather than deletes.
  const discussionsToDelete =
    changed ?? (doc && !doc.charge ? doc.discussionSummary.total : undefined);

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
    if (!doc) {
      return t(
        'Its discussions could not be counted. If they would be deleted, you will be asked again first.',
      );
    }
    const { total, open: openIssues } = doc.discussionSummary;
    if (total === 0) {
      return undefined;
    }
    return doc.charge
      ? t('Its {discussions} will move to its charge.', { discussions: discussionsLabel(total) })
      : t('Its {discussions} will be deleted with it, with all their messages.', {
          discussions: discussionsWithOpenLabel(total, openIssues),
        });
  }

  function onConfirm(): void {
    deleteDocument({ documentId, discussionsToDelete }).then(result => {
      if (!result) {
        // failed: the hook already reported it
        return;
      }
      if (isDiscussionsChanged(result)) {
        askAgain(result.discussionsChanged);
        return;
      }
      if (result.deletedChargeId && onChargeDeleted) {
        onChargeDeleted(result.deletedChargeId);
      } else {
        // no charge was deleted, or the consumer refreshes from a list that isn't charge-scoped
        onChange();
      }
      onDone?.();
    });
  }

  return (
    <ConfirmationModal
      onConfirm={onConfirm}
      title={t('Are you sure you want to delete this document?')}
      description={description()}
      confirmDisabled={counting}
      open={open}
      setOpen={setOpen}
    >
      {setExternalOpen ? undefined : (
        <Button
          variant="ghost"
          size="icon"
          className="size-7.5 text-red-500"
          aria-label={t('Delete document')}
          title={t('Delete document')}
        >
          <Trash className="size-5" />
        </Button>
      )}
    </ConfirmationModal>
  );
}
