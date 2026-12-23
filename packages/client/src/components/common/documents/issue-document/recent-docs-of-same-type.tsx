'use client';

import { useQuery } from 'urql';
import { DocumentType, RecentIssuedDocumentsOfSameTypeDocument } from '../../../../gql/graphql.js';
import { t } from '../../../../i18n/index.js';
import { DocumentsTable } from '../../../documents-table/index.js';
import { Card, CardContent, CardHeader, CardTitle } from '../../../ui/card.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query RecentIssuedDocumentsOfSameType($documentType: DocumentType!) {
    recentIssuedDocumentsByType(documentType: $documentType) {
      id
      ...TableDocumentsRowFields
    }
  }
`;

interface RecentDocsOfSameTypeProps {
  documentType: DocumentType;
}

export function RecentDocsOfSameType({ documentType }: RecentDocsOfSameTypeProps) {
  const [{ data, fetching }] = useQuery({
    query: RecentIssuedDocumentsOfSameTypeDocument,
    variables: {
      documentType,
    },
  });

  const documents = data?.recentIssuedDocumentsByType ?? [];

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('Recent Documents of the Same Type')}</CardTitle>
      </CardHeader>
      <CardContent>
        {fetching ? <div>{t('Loading...')}</div> : <DocumentsTable documentsProps={documents} />}
      </CardContent>
    </Card>
  );
}
