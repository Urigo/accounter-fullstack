import { useState, type ReactElement } from 'react';
import { ExternalLink, FileX, Maximize2 } from 'lucide-react';
import { t } from '../../../i18n/index.js';
import { Button } from '../../ui/button.js';
import { DocumentImageDrawer } from '../document-image-drawer.js';
import { FilePicture } from '../file-picture.js';

type Props = {
  image?: string | URL | null;
  file?: string | URL | null;
};

/**
 * The scan of the document beside its fields, to read the values from while filling them in. It
 * fits the width; the zoomable preview, with every page, opens over it. On a narrow screen there is
 * no room beside the fields, so only the buttons are left, above them.
 */
export function DocumentScan({ image, file }: Props): ReactElement {
  const [enlarged, setEnlarged] = useState(false);

  return (
    <aside
      aria-label={t('Document scan')}
      className="order-first flex shrink-0 flex-col border-b bg-hc-inset lg:order-last lg:w-2/5 lg:border-s lg:border-b-0"
    >
      <div className="flex items-center justify-end gap-2 px-4 py-2">
        {image && (
          <Button type="button" variant="ghost" size="sm" onClick={() => setEnlarged(true)}>
            <Maximize2 className="size-4" />
            {t('Enlarge')}
          </Button>
        )}
        {file && (
          <Button variant="ghost" size="sm" asChild>
            <a href={file.toString()} target="_blank" rel="noreferrer">
              <ExternalLink className="size-4" />
              {t('Open File')}
            </a>
          </Button>
        )}
      </div>
      <div className="hidden min-h-0 flex-1 overflow-y-auto px-4 pb-4 lg:block">
        {image ? (
          <button
            type="button"
            aria-label={t('Open document scan')}
            onClick={() => setEnlarged(true)}
            className="block w-full cursor-zoom-in rounded-md border bg-white"
          >
            <FilePicture
              alt=""
              src={image.toString()}
              className="block h-auto w-full rounded-md"
              fallback={
                <span className="flex flex-col items-center gap-2 px-4 py-16 text-sm text-gray-600">
                  <FileX className="size-6" />
                  {t('This file has no preview')}
                </span>
              }
            />
          </button>
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-sm text-hc-fg-2">
            <FileX className="size-6" />
            {t('This document has no scan')}
          </div>
        )}
      </div>
      <DocumentImageDrawer src={image} opened={enlarged} onClose={() => setEnlarged(false)} />
    </aside>
  );
}
