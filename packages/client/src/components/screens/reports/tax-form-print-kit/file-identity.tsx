import type { ReactElement } from 'react';
import { Download, FileDown } from 'lucide-react';
import { base64ToBytes, downloadFile } from '../../../../helpers/files.js';
import { t } from '../../../../i18n/index.js';
import { Alert, AlertDescription, AlertTitle } from '../../../ui/alert.js';
import { Button } from '../../../ui/button.js';

/** A file the server sends inside its answer */
export type EncodedFile = {
  fileName: string;
  /** The file's bytes, as base64 */
  encodedContent: string;
};

function download({ fileName, encodedContent }: EncodedFile, type: string): void {
  downloadFile(new File([base64ToBytes(encodedContent)], fileName, { type }));
}

/** The first characters of a file's hash, as the form prints them */
export function shortFileId(contentHash: string): string {
  return contentHash.slice(0, 12);
}

/** Downloads the filled official form: the PDF to print and sign */
export function DownloadFormButton({ form }: { form: EncodedFile | null }): ReactElement {
  return (
    <Button disabled={!form} onClick={() => form && download(form, 'application/pdf')}>
      <FileDown className="size-4" />
      {t('Download the form (PDF)')}
    </Button>
  );
}

/**
 * Downloads the very file the form on the page was filled in from. The report's own download button
 * generates the file anew, and a file generated later may differ from the one that was signed.
 */
export function DownloadSignedFile({
  file,
}: {
  file: EncodedFile & { contentHash: string };
}): ReactElement {
  return (
    <div className="flex flex-wrap items-center gap-3 text-sm">
      <Button variant="outline" onClick={() => download(file, 'application/octet-stream')}>
        <Download className="size-4" />
        {t('Download the file of this form')}
      </Button>
      <span className="text-hc-fg-2">
        {t(
          'Transmit this file: the form was filled in from it, and its identifier, {id}, is on every page of the form. A file generated later may have another one.',
          { id: shortFileId(file.contentHash) },
        )}
      </span>
    </div>
  );
}

/**
 * Shown in place of a form for signature while the report has errors that block its file: there is
 * no file to fill the form in from.
 */
export function FormBlockedNotice(): ReactElement {
  return (
    <Alert variant="destructive" data-testid="form-blocked">
      <AlertTitle>{t('There is no form to sign yet')}</AlertTitle>
      <AlertDescription>
        {t(
          'The report has errors that block its file, so there is nothing to sign. Resolve them in the report, then open this page again.',
        )}
      </AlertDescription>
    </Alert>
  );
}
