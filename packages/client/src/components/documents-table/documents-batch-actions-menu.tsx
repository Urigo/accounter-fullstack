import { useState, type ReactElement } from 'react';
import { MoreVertical, ScanText, Trash } from 'lucide-react';
import { useQuery } from 'urql';
import type { AnyTable } from '@/lib/table-features.js';
import { DeleteDocumentsDiscussionsDocument } from '../../gql/graphql.js';
import { discussionsLabel, discussionsWithOpenLabel } from '../../helpers/discussions-to-delete.js';
import { useDeleteConfirmationState } from '../../hooks/use-delete-confirmation-state.js';
import {
  useDeleteDocument,
  type DocumentDiscussionsChanged,
  type DocumentToDelete,
} from '../../hooks/use-delete-document.js';
import { useReprocessDocumentOcr } from '../../hooks/use-reprocess-document-ocr.js';
import { ConfirmationModal } from '../common/index.js';
import { Button } from '../ui/button.js';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu.js';
import type { DocumentsTableRowType } from './columns.js';

/**
 * Mirror of `MAX_REPROCESS_OCR_BATCH` in
 * `packages/server/src/modules/documents/helpers/reprocess-ocr.helper.ts`. The server rejects a
 * larger request outright, so the selection is trimmed here and the remainder reported, rather than
 * sending a batch that is guaranteed to fail.
 */
const MAX_OCR_BATCH = 20;

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query DeleteDocumentsDiscussions($documentIds: [UUID!]!) {
    documentsByIds(documentIds: $documentIds) {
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

const plural = (count: number, word: string): string => `${count} ${word}${count === 1 ? '' : 's'}`;

/**
 * What deleting the selected documents does to their discussions: those of a document on a charge
 * move to it, and those of a document with no charge are deleted with it.
 */
function describeDiscussions(
  documents: {
    charge: { id: string } | null;
    discussionSummary: { total: number; open: number };
  }[],
): string | undefined {
  let deleted = 0;
  let deletedOpen = 0;
  let moved = 0;
  for (const { charge, discussionSummary } of documents) {
    if (charge) {
      moved += discussionSummary.total;
    } else {
      deleted += discussionSummary.total;
      deletedOpen += discussionSummary.open;
    }
  }
  const sentences = [
    deleted > 0 &&
      `The ${discussionsWithOpenLabel(deleted, deletedOpen)} of the documents with no charge will be deleted with them, with all their messages.`,
    moved > 0 &&
      `The ${discussionsLabel(moved)} of the documents on a charge will move to their charges.`,
  ].filter(Boolean);
  return sentences.length > 0 ? sentences.join(' ') : undefined;
}

/** What the confirmation says when it asks again for the documents the server refused. */
function describeChanged(changed: DocumentDiscussionsChanged[]): string {
  const total = changed.reduce((sum, { discussions }) => sum + discussions, 0);
  const one = changed.length === 1;
  const now = `${one ? 'Its' : 'Their'} discussions changed meanwhile: ${one ? 'it' : 'they'} now ${
    one ? 'has' : 'have'
  }`;
  return total === 0
    ? `${now} none.`
    : `${now} ${discussionsLabel(total)}, which will be deleted with ${one ? 'it' : 'them'}, with all their messages.`;
}

interface Props {
  /**
   * `AnyTable` rather than one concrete feature set: this menu is rendered from the shared select
   * column, which serves both the paginated all-documents screen and the unpaginated embedded
   * tables. Only selection APIs are used, and those exist in both sets.
   */
  table: AnyTable<DocumentsTableRowType>;
}

/**
 * Bulk-action menu rendered next to the selection column header, operating on the table's selected
 * rows. Selection is keyed by document id, so it holds across paging, sorting and filtering, and a
 * batch can be assembled from more than one page.
 */
export function DocumentsBatchActionsMenu({ table }: Props): ReactElement {
  const { batchReprocessDocumentsOcr } = useReprocessDocumentOcr();
  const { batchDeleteDocuments } = useDeleteDocument();
  const [ocrConfirmOpen, setOcrConfirmOpen] = useState(false);
  // While asking again, `changed` holds the documents the server refused and their new numbers.
  const {
    open: deleteConfirmOpen,
    setOpen: setDeleteConfirmOpen,
    changed,
    askAgain,
  } = useDeleteConfirmationState<DocumentDiscussionsChanged[]>();

  const { rows } = table.getSelectedRowModel();
  const selectedCount = rows.length;
  const selectedIds = rows.map(row => row.original.id);

  // Every row's `onUpdate` is the same screen-level refetch, so this is called once rather than per
  // row — iterating would fire one identical request per selected document. It is read at call time
  // rather than closed over: after an awaited mutation a refreshed row has been swapped for a new
  // object, and the captured one's callback is an inert stub.
  function refresh(): void {
    table.getSelectedRowModel().rows[0]?.original.onUpdate();
  }

  // Counted when the dialog opens, never from a cache: the numbers have to be the current ones.
  const [{ data, fetching, error }] = useQuery({
    query: DeleteDocumentsDiscussionsDocument,
    variables: { documentIds: selectedIds },
    pause: !deleteConfirmOpen || changed !== null || selectedIds.length === 0,
    requestPolicy: 'network-only',
  });
  const counting = changed === null && (fetching || (!data && !error));

  const ocrBatch = selectedIds.slice(0, MAX_OCR_BATCH);
  const ocrOverflow = selectedIds.length - ocrBatch.length;

  function onReprocess(): void {
    if (ocrBatch.length === 0) {
      return;
    }
    batchReprocessDocumentsOcr(ocrBatch).then(refresh);
  }

  function deleteDocuments(documents: DocumentToDelete[]): void {
    batchDeleteDocuments(documents).then(result => {
      if (!result) {
        return;
      }
      if (result.deleted > 0) {
        // The deleted rows are gone, so a selection still pointing at them would leave the batch
        // menu acting on documents that no longer exist. Those refused for their discussions stay
        // selected while the confirmation asks again, which also leaves `refresh` a row to read.
        const refused = result.discussionsChanged.map(({ documentId }) => [documentId, true]);
        if (refused.length > 0) {
          table.setRowSelection(Object.fromEntries(refused));
        } else {
          table.resetRowSelection();
        }
        refresh();
      }
      if (result.discussionsChanged.length > 0) {
        askAgain(result.discussionsChanged);
      }
    });
  }

  function onDelete(): void {
    if (changed) {
      // asking again: only the refused documents, with the numbers the server gave
      deleteDocuments(
        changed.map(({ documentId, discussions }) => ({
          documentId,
          discussionsToDelete: discussions,
        })),
      );
      return;
    }
    if (selectedIds.length === 0) {
      return;
    }
    // Each document gets its own number. One on a charge gets none: the server ignores it, since
    // its discussions move to the charge.
    const counted = new Map(data?.documentsByIds.map(doc => [doc.id, doc]));
    deleteDocuments(
      selectedIds.map(documentId => {
        const doc = counted.get(documentId);
        return {
          documentId,
          discussionsToDelete: doc && !doc.charge ? doc.discussionSummary.total : undefined,
        };
      }),
    );
  }

  function deleteDescription(): string | undefined {
    if (changed) {
      return describeChanged(changed);
    }
    if (counting) {
      return 'Counting their discussions…';
    }
    if (!data) {
      return 'Their discussions could not be counted. If any would be deleted, you will be asked again first.';
    }
    return describeDiscussions(data.documentsByIds);
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className="size-6"
            aria-label="Batch document actions"
            onClick={event => event.stopPropagation()}
          >
            <MoreVertical className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuItem disabled={selectedCount === 0} onSelect={() => setOcrConfirmOpen(true)}>
            <ScanText className="size-4" />
            Re-run OCR
          </DropdownMenuItem>
          <DropdownMenuItem
            variant="destructive"
            disabled={selectedCount === 0}
            onSelect={() => setDeleteConfirmOpen(true)}
          >
            <Trash className="size-4" />
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ConfirmationModal
        open={ocrConfirmOpen}
        setOpen={setOcrConfirmOpen}
        onConfirm={onReprocess}
        title={`Re-run OCR for ${ocrBatch.length} selected document${
          ocrBatch.length === 1 ? '' : 's'
        }?${ocrOverflow > 0 ? ` (${ocrOverflow} more will need a second run)` : ''}`}
      />
      <ConfirmationModal
        open={deleteConfirmOpen}
        setOpen={setDeleteConfirmOpen}
        onConfirm={onDelete}
        title={
          changed
            ? `Delete the ${plural(changed.length, 'remaining document')}?`
            : `Are you sure you want to delete ${plural(selectedCount, 'selected document')}?`
        }
        description={deleteDescription()}
        confirmDisabled={counting}
      />
    </>
  );
}
