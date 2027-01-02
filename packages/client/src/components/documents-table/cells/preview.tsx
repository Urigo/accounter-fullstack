import { useState, type ReactElement } from 'react';
import { FileText, ImageOff } from 'lucide-react';
import { t } from '../../../i18n/index.js';
import { cn } from '../../../lib/utils.js';
import { DocumentImageDrawer } from '../../common/document-image-drawer.js';
import { FilePicture } from '../../common/file-picture.js';
import type { DocumentsTableRowType } from '../columns.js';

type Props = {
  /** Any document with an image: the documents table's rows, or a VAT report record's document. */
  document: Pick<DocumentsTableRowType, 'image'>;
  /** The thumbnail's size; 64px by default. */
  className?: string;
};

function toHref(value?: string | URL | null): string | undefined {
  if (!value) {
    return undefined;
  }
  return typeof value === 'string' ? value : value.href;
}

/**
 * Inline thumbnail of the document's stored image.
 *
 * Off by default: it costs one image request per visible row, which is real weight on a table that
 * routinely lists hundreds of documents. It earns that cost when someone is working through a
 * backlog and needs to recognise documents at a glance rather than open them one by one.
 */
export const Preview = ({ document, className = 'h-16 w-16' }: Props): ReactElement => {
  const [openImage, setOpenImage] = useState(false);
  const src = toHref(document.image);

  if (!src) {
    return (
      <div
        className={cn(
          'flex items-center justify-center rounded border border-dashed text-muted-foreground',
          className,
        )}
      >
        <ImageOff className="size-4" />
      </div>
    );
  }

  return (
    <>
      <button
        type="button"
        className={cn(
          'block overflow-hidden rounded border hover:ring-2 hover:ring-ring',
          className,
        )}
        onClick={() => setOpenImage(true)}
        aria-label={t('Open document image')}
      >
        <FilePicture
          src={src}
          alt=""
          loading="lazy"
          className="h-full w-full object-cover"
          fallback={<FileText className="mx-auto size-5 text-muted-foreground" />}
        />
      </button>
      <DocumentImageDrawer
        src={document.image}
        opened={openImage}
        onClose={(): void => setOpenImage(false)}
      />
    </>
  );
};
