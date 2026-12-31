import { useEffect, type ReactElement } from 'react';
import { graphql } from 'react-relay';
import { useNavigate, useSearchParams } from 'react-router';
import { parseUuidParam } from '../../../../helpers/index.js';
import { parseYearSearchParam } from '../../../../helpers/search-params.js';
import { t } from '../../../../i18n/index.js';
import type { Shaam6111SignatureFileQuery } from '../../../../relay/__generated__/Shaam6111SignatureFileQuery.graphql.js';
import type { Shaam6111SignatureQuery } from '../../../../relay/__generated__/Shaam6111SignatureQuery.graphql.js';
import { RelayProvider } from '../../../../relay/relay-provider.js';
import { useSectionQuery } from '../../../../relay/section-query.js';
import { ROUTES } from '../../../../router/routes.js';
import { FormSignaturePage } from '../tax-form-print-kit/index.js';
import { Shaam6111SigningNote } from './signing-note.js';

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

/**
 * Asked only for a report whose file can be generated: `file` is an error otherwise. The file and
 * the form come in one answer, so the form is always the one of that file.
 */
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
 * Form 6111 to sign: the tax authority's own form, filled in from the very file that is
 * transmitted. The year and the business are in the URL, as in the report's own; without them the
 * page goes to the report.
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
  const isNamed = year !== undefined && businessId !== undefined;

  useEffect(() => {
    if (!isNamed) {
      navigate(ROUTES.REPORTS.SHAAM_6111, { replace: true });
    }
  }, [isNamed, navigate]);

  const variables = { year: year ?? 0, businessId: businessId ?? '' };
  const [validation] = useSectionQuery<Shaam6111SignatureQuery>(validationQuery, variables, {
    pause: !isNamed,
    quiet: true,
  });
  const checked = validation.data?.shaam6111.validation;
  const isValid = checked?.isValid === true;
  const [fileResult] = useSectionQuery<Shaam6111SignatureFileQuery>(fileQuery, variables, {
    pause: !isValid,
    quiet: true,
  });
  const file = isValid ? fileResult.data?.shaam6111.file : undefined;
  const error = validation.error ?? fileResult.error;

  return (
    <FormSignaturePage
      title={t('Form 6111 for signature')}
      back={
        isNamed
          ? {
              href: `${ROUTES.REPORTS.SHAAM_6111}?year=${year}&businessId=${businessId}`,
              label: t('Back to the form 6111 report of {year}', { year }),
            }
          : undefined
      }
      note={<Shaam6111SigningNote />}
      blockingIssues={
        checked && !isValid ? checked.issues.filter(issue => issue.severity === 'ERROR') : undefined
      }
      file={file}
      error={error}
      loading={!error && (validation.fetching || fileResult.fetching) && !file}
    />
  );
}
