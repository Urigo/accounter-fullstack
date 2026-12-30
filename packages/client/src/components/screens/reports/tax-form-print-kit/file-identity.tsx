import type { ReactElement } from 'react';
import { Download } from 'lucide-react';
import { base64ToBytes, downloadFile } from '../../../../helpers/files.js';
import { t } from '../../../../i18n/index.js';
import { Alert, AlertDescription, AlertTitle } from '../../../ui/alert.js';
import { Button } from '../../../ui/button.js';

/** The transmission file a form for signature is printed from */
export type TransmissionFile = {
  fileName: string;
  /** The file's bytes, as base64 */
  encodedContent: string;
  /** SHA-256 of those bytes, in hex */
  contentHash: string;
  /** When the server generated it, as an ISO date and time */
  generatedAt: string;
};

/** The first characters of the hash: enough to tell files apart, short enough to compare by eye */
export function shortFileId(contentHash: string): string {
  return contentHash.slice(0, 12);
}

/** `30/12/2026, 14:05` in the browser's time zone */
export function formatGeneratedAt(generatedAt: string): string {
  return new Date(generatedAt).toLocaleString('en-GB', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * The line at the foot of every sheet of a form for signature that ties the signed page to the
 * file it was printed from. Official form text, so Hebrew in both languages.
 */
export function FileIdentityLine({
  file,
}: {
  file: Pick<TransmissionFile, 'fileName' | 'contentHash' | 'generatedAt'>;
}): ReactElement {
  return (
    <footer
      className="mt-1 flex flex-wrap justify-between gap-x-4 border-t border-gray-400 pt-0.5 text-[8px] text-gray-700"
      data-testid="file-identity"
    >
      <span>
        הודפס מתוך הקובץ לשידור <bdi dir="ltr">{file.fileName}</bdi>
      </span>
      <span>
        מזהה הקובץ (SHA-256){' '}
        <bdi dir="ltr" className="font-mono font-bold" data-testid="file-id">
          {shortFileId(file.contentHash)}
        </bdi>
      </span>
      <span>
        הופק ב־<bdi dir="ltr">{formatGeneratedAt(file.generatedAt)}</bdi>
      </span>
    </footer>
  );
}

/**
 * Downloads the very file the form on the page was printed from. The report's own download button
 * generates the file anew, and a file generated later may differ from the one that was signed.
 */
export function DownloadSignedFile({ file }: { file: TransmissionFile }): ReactElement {
  return (
    <div className="flex flex-wrap items-center gap-3 text-sm print:hidden">
      <Button
        variant="outline"
        onClick={() =>
          downloadFile(
            new File([base64ToBytes(file.encodedContent)], file.fileName, {
              type: 'application/octet-stream',
            }),
          )
        }
      >
        <Download className="size-4" />
        {t('Download the file of this form')}
      </Button>
      <span className="text-muted-foreground">
        {t(
          'Transmit this file: the form below was printed from it, and they carry the same identifier. A file generated later has another one.',
        )}
      </span>
    </div>
  );
}

/**
 * Shown in place of a form for signature while the report has errors that block its file: there is
 * no file to print it from. It is printed too, so a page printed from the browser's own menu cannot
 * pass for the form.
 */
export function FormBlockedNotice(): ReactElement {
  return (
    <Alert variant="destructive" data-testid="form-blocked">
      <AlertTitle>{t('There is no form to sign yet')}</AlertTitle>
      <AlertDescription>
        {t(
          'The report has errors that block its file, so there is nothing to print. Resolve them in the report, then open this page again.',
        )}
      </AlertDescription>
    </Alert>
  );
}
