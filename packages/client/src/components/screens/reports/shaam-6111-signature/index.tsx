import { useEffect, type ReactElement } from 'react';
import { graphql } from 'react-relay';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { parseUuidParam } from '../../../../helpers/index.js';
import { parseYearSearchParam } from '../../../../helpers/search-params.js';
import { t } from '../../../../i18n/index.js';
import type { Shaam6111SignatureFileQuery } from '../../../../relay/__generated__/Shaam6111SignatureFileQuery.graphql.js';
import type { Shaam6111SignatureQuery } from '../../../../relay/__generated__/Shaam6111SignatureQuery.graphql.js';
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
import { Shaam6111Sheets } from './shaam-6111-sheets.js';

const validationQuery = graphql`
  query Shaam6111SignatureQuery($year: Int!, $businessId: UUID!) {
    shaam6111(year: $year, businessId: $businessId) {
      id
      year
      validation {
        isValid
        issues {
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
  query Shaam6111SignatureFileQuery($year: Int!, $businessId: UUID!) {
    shaam6111(year: $year, businessId: $businessId) {
      id
      year
      file {
        id
        fileName
        encodedContent
        contentHash
        generatedAt
      }
      ...Shaam6111Sheets_report
    }
  }
`;

/**
 * Form 6111 as a printable form to sign: the official pages filled in from the very file that is
 * transmitted, with the places to sign. The year and the business are in the URL (`?year=` and
 * `?businessId=`); without them the page goes to the report. A report with errors that block its
 * file has no form for signature either.
 */
export const Shaam6111Signature = (): ReactElement => (
  <RelayProvider>
    <Shaam6111SignatureScreen />
  </RelayProvider>
);

function Shaam6111SignatureScreen(): ReactElement {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const year = parseYearSearchParam(searchParams.get('year'));
  const businessId = parseUuidParam(searchParams.get('businessId'));
  const asked = year !== undefined && businessId !== undefined;

  useEffect(() => {
    if (!asked) {
      navigate(ROUTES.REPORTS.SHAAM_6111, { replace: true });
    }
  }, [asked, navigate]);

  const [validation] = useSectionQuery<Shaam6111SignatureQuery>(
    validationQuery,
    { year: year ?? 0, businessId: businessId ?? '' },
    { pause: !asked, quiet: true },
  );
  const checked = validation.data?.shaam6111.validation;
  const isValid = checked?.isValid === true;
  const [fileResult] = useSectionQuery<Shaam6111SignatureFileQuery>(
    fileQuery,
    { year: year ?? 0, businessId: businessId ?? '' },
    { pause: !isValid, quiet: true },
  );
  const report = isValid ? fileResult.data?.shaam6111 : undefined;
  const file = report?.file;

  return (
    <PrintableReportPage
      title={t('Form 6111 for signature')}
      description={t(
        'The coded financial statements as they are transmitted, to print and sign. Every figure is read from the file for the tax authority.',
      )}
      printFileName={`6111_${year}_${file ? shortFileId(file.contentHash) : ''}`}
      ready={checked !== undefined && (!isValid || !!file)}
      fetching={validation.fetching || fileResult.fetching}
      error={validation.error ?? fileResult.error}
      printDisabled={!file}
      controls={
        asked && (
          <div className="print:hidden">
            <Button asChild variant="link" className="px-0">
              <Link to={`${ROUTES.REPORTS.SHAAM_6111}?year=${year}&businessId=${businessId}`}>
                {t('Back to the form 6111 report of {year}', { year })}
              </Link>
            </Button>
          </div>
        )
      }
    >
      {checked && !isValid && (
        <>
          <FormBlockedNotice />
          <FormIssues issues={checked.issues.filter(issue => issue.severity === 'ERROR')} />
        </>
      )}
      {report && file && (
        <>
          <DownloadSignedFile file={file} />
          <Shaam6111Sheets data={report} />
        </>
      )}
    </PrintableReportPage>
  );
}
