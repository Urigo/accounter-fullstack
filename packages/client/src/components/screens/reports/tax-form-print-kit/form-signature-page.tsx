import type { ReactElement, ReactNode } from 'react';
import { TriangleAlert } from 'lucide-react';
import { Link } from 'react-router';
import { requestErrorMessage } from '../../../../helpers/response-error.js';
import { t } from '../../../../i18n/index.js';
import { PageLayout } from '../../../layout/page-layout.js';
import { AccounterBarSpinner } from '../../../ui/accounter-spinner.js';
import { Alert, AlertDescription, AlertTitle } from '../../../ui/alert.js';
import { Button } from '../../../ui/button.js';
import {
  DownloadFormButton,
  DownloadSignedFile,
  FormBlockedNotice,
  type EncodedFile,
} from './file-identity.js';
import { FormIssues } from './form-issues.js';
import type { FormIssue } from './issues.js';
import { OfficialFormPages } from './official-form-pages.js';

/** Says, before anyone signs, which values are on a sheet after the form and not in their place */
function ContinuationSheetWarning({ values }: { values: readonly string[] }): ReactElement | null {
  if (values.length === 0) {
    return null;
  }
  return (
    <Alert
      className="border-amber-300 bg-amber-50 text-amber-900 [&>svg]:text-amber-700"
      data-testid="continuation-sheet"
    >
      <TriangleAlert className="size-4" />
      <AlertTitle>{t('Not everything fits on the official form')}</AlertTitle>
      <AlertDescription>
        {t(
          'These values are on a continuation sheet after the form. Check them before you sign, and sign and keep the sheet with the form.',
        )}
        <ul className="mt-2 list-disc space-y-1 ps-5">
          {values.map((label, index) => (
            <li key={`${label}-${index}`}>
              <bdi>{label}</bdi>
            </li>
          ))}
        </ul>
      </AlertDescription>
    </Alert>
  );
}

/**
 * The page of a form to sign: the tax authority's own form, filled in from the very file that is
 * transmitted. A report with errors that block its file has no form either, and says why.
 */
export function FormSignaturePage({
  title,
  back,
  note,
  blockingIssues,
  file,
  error,
  loading,
}: {
  title: string;
  /** The report the form belongs to; none while the URL does not name one */
  back?: { href: string; label: string };
  /** What to know about signing this form, above it */
  note?: ReactNode;
  /** The errors that block the file; undefined when there are none, or before they are known */
  blockingIssues?: readonly FormIssue[];
  file:
    | (EncodedFile & {
        contentHash: string;
        formForSignature:
          (EncodedFile & { onContinuationSheet: readonly string[] }) | null | undefined;
      })
    | null
    | undefined;
  error?: Error;
  loading: boolean;
}): ReactElement {
  const form = file?.formForSignature ?? null;
  return (
    <PageLayout
      title={title}
      description={t(
        'The official form of the tax authority, filled in from the file that is transmitted to it. Download the PDF to print and sign.',
      )}
      headerActions={<DownloadFormButton form={form} />}
    >
      <div className="flex flex-col gap-6 pb-10">
        {back && (
          <div>
            <Button asChild variant="link" className="px-0">
              <Link to={back.href}>{back.label}</Link>
            </Button>
          </div>
        )}
        {form && <ContinuationSheetWarning values={form.onContinuationSheet} />}
        {note}
        {loading && <AccounterBarSpinner className="mx-auto h-12 w-40" />}
        {error && (
          <Alert variant="destructive" data-testid="form-error">
            <AlertTitle>{t('The form for signature is not available')}</AlertTitle>
            <AlertDescription>{requestErrorMessage(error)}</AlertDescription>
          </Alert>
        )}
        {blockingIssues && (
          <>
            <FormBlockedNotice />
            <FormIssues issues={blockingIssues} />
          </>
        )}
        {file && form && (
          <>
            <DownloadSignedFile file={file} />
            <OfficialFormPages encodedContent={form.encodedContent} />
          </>
        )}
      </div>
    </PageLayout>
  );
}
