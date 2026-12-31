import { useEffect, type ReactElement } from 'react';
import { graphql } from 'react-relay';
import { useNavigate, useSearchParams } from 'react-router';
import { parseYearSearchParam } from '../../../../helpers/search-params.js';
import { t } from '../../../../i18n/index.js';
import type { Form1214SignatureFileQuery } from '../../../../relay/__generated__/Form1214SignatureFileQuery.graphql.js';
import type { Form1214SignatureQuery } from '../../../../relay/__generated__/Form1214SignatureQuery.graphql.js';
import { RelayProvider } from '../../../../relay/relay-provider.js';
import { useSectionQuery } from '../../../../relay/section-query.js';
import { ROUTES } from '../../../../router/routes.js';
import { FormSignaturePage } from '../tax-form-print-kit/index.js';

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

/**
 * Asked only for a report whose file can be generated: `file` is an error otherwise. The file and
 * the form come in one answer, so the form is always the one of that file.
 */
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
        formForSignature {
          fileName
          encodedContent
          onContinuationSheet
        }
      }
    }
  }
`;

/**
 * Form 1214 to sign: the tax authority's own form, filled in from the very file that is
 * transmitted. The year is in the URL (`?year=`); without one the page goes to the report. A report
 * with errors that block its file has no form for signature either.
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
  const file = isValid ? fileResult.data?.report1214.file : undefined;
  const error = validation.error ?? fileResult.error;

  return (
    <FormSignaturePage
      title={t('Form 1214 for signature')}
      back={
        year === undefined
          ? undefined
          : {
              href: ROUTES.REPORTS.FORM_1214(year),
              label: t('Back to the form 1214 report of {year}', { year }),
            }
      }
      blockingIssues={checked && !isValid ? checked.errors : undefined}
      file={file}
      error={error}
      loading={!error && (validation.fetching || fileResult.fetching) && !file}
    />
  );
}
