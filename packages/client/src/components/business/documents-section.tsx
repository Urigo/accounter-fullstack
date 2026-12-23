import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card.js';
import { t } from '../../i18n/index.js';
import {
  prefetchRecentBusinessDocs,
  RecentBusinessDocs,
} from '../common/documents/issue-document/recent-business-docs.js';

/** Documents the tab lists at first, and how many more each "Show more" adds. */
const DOCUMENTS_PAGE_SIZE = 50;

/** Fetches the tab's first page of documents before it opens. */
export function prefetchDocumentsSection(businessId: string): Promise<void> | null {
  return prefetchRecentBusinessDocs(businessId, DOCUMENTS_PAGE_SIZE);
}

interface Props {
  businessId: string;
}

export function DocumentsSection({ businessId }: Props) {
  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle>{t('Documents')}</CardTitle>
            <CardDescription>
              {t('Invoices, proformas, receipts, and other accounting documents')}
            </CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        <RecentBusinessDocs
          key={businessId}
          businessId={businessId}
          linkedDocumentIds={[]}
          pageSize={DOCUMENTS_PAGE_SIZE}
        />
      </CardContent>
    </Card>
  );
}
