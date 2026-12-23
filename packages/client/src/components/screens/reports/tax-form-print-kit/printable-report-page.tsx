import type { ReactElement, ReactNode } from 'react';
import { Info, Printer } from 'lucide-react';
import { usePrintDocumentTitle } from '../../../../hooks/use-print-document-title.js';
import { t } from '../../../../i18n/index.js';
import { PageLayout } from '../../../layout/page-layout.js';
import { AccounterBarSpinner } from '../../../ui/accounter-spinner.js';
import { Alert, AlertDescription, AlertTitle } from '../../../ui/alert.js';
import { Button } from '../../../ui/button.js';

/** The shape of a failed query the page can show: urql's `CombinedError` fits it as it is */
export type ReportLoadError = {
  message: string;
  graphQLErrors?: readonly { message: string }[];
  networkError?: { message: string } | null;
};

/** The question asked before printing a form that still has errors */
export function printWithErrorsMessage(errors: number): string {
  return errors === 1
    ? t('The report has 1 unresolved error: the form is not ready to file. Print it anyway?')
    : t(
        'The report has {count} unresolved errors: the form is not ready to file. Print it anyway?',
        {
          count: errors,
        },
      );
}

/**
 * What the print button asks before printing: the errors' question, led by the notice when there
 * is one, or the notice with the same question; null when there is nothing to ask
 */
export function printConfirmation(errorCount: number, notice?: string): string | null {
  if (errorCount > 0) {
    return notice
      ? `${notice}\n\n${printWithErrorsMessage(errorCount)}`
      : printWithErrorsMessage(errorCount);
  }
  return notice ? `${notice}\n\n${t('Print it anyway?')}` : null;
}

type Props = {
  title: string;
  description: string;
  /** The PDF's default name: the browser names a printed page after its title */
  printFileName: string;
  /** The report is loaded and for the year asked: its content is shown, and it can be printed */
  ready: boolean;
  /** A query is running (it may be a reload, with the previous content still shown) */
  fetching: boolean;
  error?: ReportLoadError;
  /** How many errors the report has. The page asks before printing when it is more than zero */
  errorCount?: number;
  /**
   * Something the person should know before printing that is not an error (a part of the form
   * left to fill in by hand), worded as a statement. The page asks before printing when it is set,
   * with the errors' question when there are errors too.
   */
  printNotice?: string;
  /** The form cannot be printed (there is nothing to print for the year): the button is disabled */
  printDisabled?: boolean;
  /** The report's controls (usually a `ReportControls`) */
  controls: ReactNode;
  /** The report itself; shown only when `ready` */
  children: ReactNode;
};

/**
 * The page around a printable official form: title, a "Print / Save PDF" button, the controls,
 * and the loading and error states. The form and what goes with it (banners, issues) are its
 * children. Everything but the form itself is `print:hidden`, so printing the page prints the form
 * alone. Its error message is shown inline, so the query should opt out of the client-wide toast
 * (`SUPPRESS_ERROR_TOAST_CONTEXT`).
 */
export function PrintableReportPage({
  title,
  description,
  printFileName,
  ready,
  fetching,
  error,
  errorCount = 0,
  printNotice,
  printDisabled = false,
  controls,
  children,
}: Props): ReactElement {
  usePrintDocumentTitle(printFileName);

  const print = () => {
    const message = printConfirmation(errorCount, printNotice);
    if (message !== null && !window.confirm(message)) {
      return;
    }
    window.print();
  };

  return (
    <PageLayout
      title={title}
      description={description}
      hideHeaderInPrint
      headerActions={
        <Button
          onClick={print}
          disabled={!ready || fetching || printDisabled}
          className="print:hidden"
        >
          <Printer className="size-4" />
          {t('Print / Save PDF')}
        </Button>
      }
    >
      <div className="flex flex-col gap-6 pb-10 print:gap-0 print:pb-0">
        {controls}

        {fetching && !ready && <AccounterBarSpinner className="mx-auto h-12 w-40 print:hidden" />}

        {error && (
          <Alert variant="destructive" className="print:hidden">
            <AlertTitle>{t('Could not load the report')}</AlertTitle>
            <AlertDescription>
              {error.graphQLErrors?.[0]?.message ?? error.networkError?.message ?? error.message}
            </AlertDescription>
          </Alert>
        )}

        {ready && children}
      </div>
    </PageLayout>
  );
}

/**
 * The banner above a form the books say is not required for the year. The form is still shown
 * under it, so the accountant can see what it would hold. On screen only.
 */
export function NotRequiredBanner({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}): ReactElement {
  return (
    <Alert className="print:hidden" data-testid="not-required-banner">
      <Info className="size-4" />
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription>{children}</AlertDescription>
    </Alert>
  );
}

/** Dims its content while the report reloads, so the stale figures do not look final */
export function ReloadingFade({
  fetching,
  children,
}: {
  fetching: boolean;
  children: ReactNode;
}): ReactElement {
  return (
    <div className={fetching ? 'opacity-60 transition-opacity' : 'transition-opacity'}>
      {children}
    </div>
  );
}
