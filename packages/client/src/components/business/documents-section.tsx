import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card.js';
import {
  prefetchRecentBusinessDocs,
  RecentBusinessDocs,
} from '../common/documents/issue-document/recent-business-docs.js';

/** The most documents the tab lists. */
const DOCUMENTS_LIMIT = 1000;

/** Fetches the tab's documents before it opens. */
export function prefetchDocumentsSection(businessId: string): Promise<void> | null {
  return prefetchRecentBusinessDocs(businessId, DOCUMENTS_LIMIT);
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
            <CardTitle>Documents</CardTitle>
            <CardDescription>
              Invoices, proformas, receipts, and other accounting documents
            </CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        <RecentBusinessDocs
          businessId={businessId}
          linkedDocumentIds={[]}
          limit={DOCUMENTS_LIMIT}
        />
      </CardContent>
    </Card>
  );
}
