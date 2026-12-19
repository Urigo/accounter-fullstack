import { useCallback, useState, type DragEvent, type ReactElement } from 'react';
import { toast } from 'sonner';
import { useUploadMultipleDocuments } from '../../../hooks/use-upload-multiple-documents.js';
import { t } from '../../../i18n/index.js';
import { cn } from '../../../lib/utils.js';

type DropHandlers<T extends HTMLElement> = {
  onDragOver: (event: DragEvent<T>) => void;
  onDragLeave: (event: DragEvent<T>) => void;
  onDrop: (event: DragEvent<T>) => void;
};

export type ChargeFileDrop<T extends HTMLElement> = {
  /** Spread onto every element that should accept the drop. */
  dropProps: DropHandlers<T>;
  /** Files are being dragged over one of those elements. */
  dragging: boolean;
  /** An upload from an earlier drop is in flight. */
  uploading: boolean;
};

/** Whether the drag carries files, rather than text or an element dragged within the page. */
function carriesFiles(event: DragEvent): boolean {
  return [...(event.dataTransfer?.types ?? [])].includes('Files');
}

/**
 * Makes elements a drop target for documents: files dropped on them are uploaded to the charge.
 * `onChange` is called once an upload finishes with at least one document attached to the charge,
 * so the caller can refresh it; not when the upload fails outright, or when every file failed.
 */
export function useChargeFileDrop<T extends HTMLElement>(
  chargeId: string,
  onChange?: () => void,
): ChargeFileDrop<T> {
  const { uploading, uploadMultipleDocuments } = useUploadMultipleDocuments();
  const [dragging, setDragging] = useState(false);

  const onDragOver = useCallback((event: DragEvent<T>): void => {
    if (!carriesFiles(event)) {
      return;
    }
    // Without this the browser opens the file instead of dropping it here.
    event.preventDefault();
    setDragging(true);
  }, []);

  const onDragLeave = useCallback((event: DragEvent<T>): void => {
    // Moving onto a child fires a leave on the parent too: only leaving the element counts.
    if (!(
      event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)
    )) {
      setDragging(false);
    }
  }, []);

  const onDrop = useCallback(
    (event: DragEvent<T>): void => {
      event.preventDefault();
      setDragging(false);
      const documents = [...event.dataTransfer.files];
      if (documents.length === 0) {
        toast.error(t('Error'), { description: t('No files found in the drop'), duration: 5000 });
        return;
      }
      void uploadMultipleDocuments({ documents, chargeId, isSensitive: false }).then(uploaded => {
        if (uploaded && uploaded.length > 0) {
          onChange?.();
        }
      });
    },
    [uploadMultipleDocuments, chargeId, onChange],
  );

  return { dropProps: { onDragOver, onDragLeave, onDrop }, dragging, uploading };
}

/** Classes for a table row that accepts a document drop, while files are dragged over it. */
export function dropRowClassName({
  dragging,
  uploading,
}: Pick<ChargeFileDrop<HTMLElement>, 'dragging' | 'uploading'>): string {
  return cn(
    dragging && 'bg-blue-50 outline-2 -outline-offset-2 outline-blue-400 outline-dashed',
    uploading && 'opacity-60',
  );
}

type Props = {
  children?: ReactElement | ReactElement[];
  chargeId: string;
  /**
   * Called once an upload finishes with at least one document attached to the charge, so the
   * caller can refresh it. Not called when the upload fails outright, or when every file failed.
   */
  onChange?: () => void;
};

/** A bare drop target wrapping its children: files dropped on it are uploaded to the charge. */
export const DragFile = ({ children, chargeId, onChange }: Props): ReactElement => {
  const { dropProps, dragging, uploading } = useChargeFileDrop<HTMLDivElement>(chargeId, onChange);
  return (
    <div
      className={cn(
        'h-full w-full',
        dragging && 'rounded-md outline-2 outline-blue-400 outline-dashed',
        uploading && 'pointer-events-none opacity-60',
      )}
      {...dropProps}
    >
      {children}
    </div>
  );
};
