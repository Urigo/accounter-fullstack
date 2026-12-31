'use client';

import { graphql } from 'react-relay';
import { DocumentType } from '../../../../gql/graphql.js';
import { t } from '../../../../i18n/index.js';
import type { RecentDocsOfSameTypeQuery } from '../../../../relay/__generated__/RecentDocsOfSameTypeQuery.graphql.js';
import { useSectionQuery } from '../../../../relay/section-query.js';
import { asUrqlFragment } from '../../../../relay/shared-fragment-data.js';
import { DocumentsTable } from '../../../documents-table/index.js';
import { Card, CardContent, CardHeader, CardTitle } from '../../../ui/card.js';

const recentDocsOfSameTypeQuery = graphql`
  query RecentDocsOfSameTypeQuery($documentType: DocumentType!) {
    recentIssuedDocumentsByType(documentType: $documentType) {
      id
      ...sharedFragments_TableDocumentsRowFields @relay(mask: false)
    }
  }
`;

interface RecentDocsOfSameTypeProps {
  documentType: DocumentType;
}

export function RecentDocsOfSameType({ documentType }: RecentDocsOfSameTypeProps) {
  const [{ data, fetching }] = useSectionQuery<RecentDocsOfSameTypeQuery>(
    recentDocsOfSameTypeQuery,
    {
      documentType,
    },
  );

  const documents = data?.recentIssuedDocumentsByType ?? [];

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('Recent Documents of the Same Type')}</CardTitle>
      </CardHeader>
      <CardContent>
        {fetching ? (
          <div>{t('Loading...')}</div>
        ) : (
          <DocumentsTable documentsProps={asUrqlFragment(documents)} />
        )}
      </CardContent>
    </Card>
  );
}
