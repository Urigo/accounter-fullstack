import { useEffect, type ReactElement } from 'react';
import { graphql } from 'react-relay';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { parseYearSearchParam } from '../../../../helpers/search-params.js';
import { t } from '../../../../i18n/index.js';
import type { Form1214SignatureFileQuery } from '../../../../relay/__generated__/Form1214SignatureFileQuery.graphql.js';
import type { Form1214SignatureQuery } from '../../../../relay/__generated__/Form1214SignatureQuery.graphql.js';
import { RelayProvider } from '../../../../relay/relay-provider.js';
import { useSectionQuery } from '../../../../relay/section-query.js';
import { ROUTES } from '../../../../router/routes.js';
import { Button } from '../../../ui/button.js';
import {
  DownloadSignedFile,
  FormBlockedNotice,
  FormIssues,
  PrintableReportPage,
  shortFileId,
} from '../tax-form-print-kit/index.js';
import { Form1214Sheets } from './form-1214-sheets.js';

const validationQuery = graphql`
  query Form1214SignatureQuery($year: Int!) {
    report1214(year: $year) {
      id
      year
      validation {
        isValid
        errors {
          ruleId
          severity
          message
          path
        }
      }
    }
  }
`;

/** Asked only for a report whose file can be generated: `file` is an error otherwise */
const fileQuery = graphql`
  query Form1214SignatureFileQuery($year: Int!) {
    report1214(year: $year) {
      id
      year
      file {
        id
        fileName
        encodedContent
        contentHash
        generatedAt
      }
      ...Form1214Sheets_report
    }
  }
`;

/**
 * Form 1214 as a printable form to sign: the official pages filled in from the very file that is
 * transmitted, with the places to sign. The year is in the URL (`?year=`); without one the page
 * goes to the report. A report with errors that block its file has no form for signature either.
 */
export const Form1214Signature = (): ReactElement => (
  <RelayProvider>
    <Form1214SignatureScreen />
  </RelayProvider>
);

function Form1214SignatureScreen(): ReactElement {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const year = parseYearSearchParam(searchParams.get('year'));

  useEffect(() => {
    if (year === undefined) {
      navigate(ROUTES.REPORTS.FORM_1214(), { replace: true });
    }
  }, [year, navigate]);

  const [validation] = useSectionQuery<Form1214SignatureQuery>(
    validationQuery,
    { year: year ?? 0 },
    { pause: year === undefined, quiet: true },
  );
  const checked = validation.data?.report1214.validation;
  const isValid = checked?.isValid === true;
  const [fileResult] = useSectionQuery<Form1214SignatureFileQuery>(
    fileQuery,
    { year: year ?? 0 },
    { pause: !isValid, quiet: true },
  );
  const report = isValid ? fileResult.data?.report1214 : undefined;
  const file = report?.file;

  return (
    <PrintableReportPage
      title={t('Form 1214 for signature')}
      description={t(
        'The annual company report as it is transmitted, to print and sign. Every figure is read from the file for the tax authority.',
      )}
      printFileName={`1214_${year}_${file ? shortFileId(file.contentHash) : ''}`}
      ready={checked !== undefined && (!isValid || !!file)}
      fetching={validation.fetching || fileResult.fetching}
      error={validation.error ?? fileResult.error}
      printDisabled={!file}
      controls={
        year !== undefined && (
          <div className="print:hidden">
            <Button asChild variant="link" className="px-0">
              <Link to={ROUTES.REPORTS.FORM_1214(year)}>
                {t('Back to the form 1214 report of {year}', { year })}
              </Link>
            </Button>
          </div>
        )
      }
    >
      {checked && !isValid && (
        <>
          <FormBlockedNotice />
          <FormIssues issues={checked.errors} />
        </>
      )}
      {report && file && (
        <>
          <DownloadSignedFile file={file} />
          <Form1214Sheets data={report} />
        </>
      )}
    </PrintableReportPage>
  );
}
