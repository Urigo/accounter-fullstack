import { useEffect, useRef, useState, type ReactElement } from 'react';
import type { PDFDocumentLoadingTask, PDFDocumentProxy } from 'pdfjs-dist';
import { base64ToBytes } from '../../../../helpers/files.js';
import { t } from '../../../../i18n/index.js';
import { AccounterBarSpinner } from '../../../ui/accounter-spinner.js';
import { Alert, AlertDescription, AlertTitle } from '../../../ui/alert.js';

/** CSS pixels for each point of the page: an A4 page is then 893 pixels wide */
const SCALE = 1.5;

/** pdf.js is large, so it is fetched only by a page that shows a PDF */
async function openPdf(encodedContent: string): Promise<PDFDocumentLoadingTask> {
  const [pdfjs, { default: workerSrc }] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;
  return pdfjs.getDocument({ data: base64ToBytes(encodedContent) });
}

/**
 * Every page of an official form's PDF, one under the other, to look over before signing. On screen
 * only: what is printed and signed is the PDF itself, which is sharp at any size. The browser's own
 * viewer is no option: the site's security policy allows no frames.
 */
export function OfficialFormPages({ encodedContent }: { encodedContent: string }): ReactElement {
  const [document, setDocument] = useState<PDFDocumentProxy>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let closed = false;
    let task: PDFDocumentLoadingTask | undefined;
    setDocument(undefined);
    setFailed(false);
    openPdf(encodedContent)
      .then(async opened => {
        task = opened;
        if (closed) {
          await opened.destroy();
          return;
        }
        const loaded = await opened.promise;
        if (!closed) {
          setDocument(loaded);
        }
      })
      .catch(error => {
        if (!closed) {
          console.error(error);
          setFailed(true);
        }
      });
    return () => {
      closed = true;
      void task?.destroy();
    };
  }, [encodedContent]);

  if (failed) {
    return (
      <Alert variant="destructive" className="print:hidden">
        <AlertTitle>{t('The form cannot be shown here')}</AlertTitle>
        <AlertDescription>
          {t('Download the PDF and open it on your computer instead.')}
        </AlertDescription>
      </Alert>
    );
  }
  if (!document) {
    return <AccounterBarSpinner className="mx-auto h-12 w-40 print:hidden" />;
  }
  return (
    <div className="flex flex-col items-center gap-4 print:hidden" data-testid="official-form">
      {Array.from({ length: document.numPages }, (_, index) => (
        <PdfPage key={index} document={document} number={index + 1} />
      ))}
    </div>
  );
}

function PdfPage({
  document,
  number,
}: {
  document: PDFDocumentProxy;
  number: number;
}): ReactElement {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let closed = false;
    let stop: (() => void) | undefined;
    document
      .getPage(number)
      .then(page => {
        const canvas = canvasRef.current;
        if (closed || !canvas) {
          return undefined;
        }
        const viewport = page.getViewport({ scale: SCALE * window.devicePixelRatio });
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        const rendering = page.render({ canvas, viewport });
        stop = () => rendering.cancel();
        return rendering.promise;
      })
      .catch(error => {
        // a page left before it was drawn stops drawing with an error of its own
        if (!closed) {
          console.error(error);
        }
      });
    return () => {
      closed = true;
      stop?.();
    };
  }, [document, number]);

  return (
    // pdf.js places each letter from its left edge; in a right-to-left page a canvas would take it
    // as the right one, and the letters would overlap
    <canvas
      ref={canvasRef}
      dir="ltr"
      role="img"
      aria-label={t('Page {page} of {pages}', { page: number, pages: document.numPages })}
      className="aspect-[210/297] w-full max-w-[893px] border border-gray-300 bg-white shadow-sm"
    />
  );
}
