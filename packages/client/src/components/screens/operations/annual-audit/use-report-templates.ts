import { graphql } from 'react-relay';
import type { UseReportTemplatesQuery } from '../../../../relay/__generated__/UseReportTemplatesQuery.graphql.js';
import { useSectionQuery } from '../../../../relay/section-query.js';

const reportTemplatesQuery = graphql`
  query UseReportTemplatesQuery {
    allDynamicReports {
      id
      name
      isLocked
    }
  }
`;

type Templates = UseReportTemplatesQuery['response']['allDynamicReports'];

const NONE: Templates = [];

/**
 * The dynamic report templates, for the steps that pick one. They share one request, and one copy:
 * reading the list again for one step brings it up to date in the other.
 */
export function useReportTemplates(): {
  templates: Templates;
  fetching: boolean;
  refetch: () => Promise<void>;
} {
  const [{ data, fetching }, refetch] = useSectionQuery<UseReportTemplatesQuery>(
    reportTemplatesQuery,
    {},
  );
  return { templates: data?.allDynamicReports ?? NONE, fetching, refetch };
}
