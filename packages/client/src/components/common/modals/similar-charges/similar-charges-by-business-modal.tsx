'use client';

import { useCallback, useMemo } from 'react';
import { ErrorBoundary } from 'react-error-boundary';
import { graphql } from 'react-relay';
import { t } from '../../../../i18n/index.js';
import type { SimilarChargesByBusinessModalQuery } from '../../../../relay/__generated__/SimilarChargesByBusinessModalQuery.graphql.js';
import { useFormQuery } from '../../../../relay/form-query.js';
import { RelayProvider } from '../../../../relay/relay-provider.js';
import { Dialog, DialogContent } from '../../../ui/dialog.js';
import { AccounterLoader } from '../../index.js';
import { SimilarChargesTable } from './similar-charges-table.js';

const query = graphql`
  query SimilarChargesByBusinessModalQuery(
    $businessId: UUID!
    $tagsDifferentThan: [String!]
    $descriptionDifferentThan: String
  ) {
    similarChargesByBusiness(
      businessId: $businessId
      tagsDifferentThan: $tagsDifferentThan
      descriptionDifferentThan: $descriptionDifferentThan
    ) {
      id
      ...SimilarChargesTable_charges
    }
  }
`;

export function SimilarChargesByBusinessModal({
  businessId,
  tagIds,
  description,
  open,
  onOpenChange,
  onClose,
}: {
  businessId: string;
  tagIds?: { id: string }[];
  description?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onClose?: () => void;
}) {
  const { data, fetching } = useFormQuery<SimilarChargesByBusinessModalQuery>(
    query,
    {
      businessId,
      tagsDifferentThan: tagIds ? tagIds.map(t => t.id) : undefined,
      descriptionDifferentThan: description,
    },
    { pause: !open || !(tagIds || description) },
  );

  const onDialogChange = useCallback(
    (openState: boolean) => {
      onOpenChange(openState);
      if (open && !openState) {
        onClose?.();
      }
    },
    [onOpenChange, onClose, open],
  );

  const shouldShowModal = useMemo(() => {
    return open && (!!tagIds || !!description) && data && data?.similarChargesByBusiness.length > 0;
  }, [open, tagIds, description, data]);

  return (
    <Dialog open={shouldShowModal} onOpenChange={onDialogChange}>
      <DialogContent
        className="grid-cols-[minmax(0,1fr)] overflow-y-auto max-h-[calc(100vh-2rem)] w-max min-w-[min(32rem,calc(100vw-2rem))] max-w-[calc(100vw-2rem)] sm:max-w-[calc(100vw-4rem)]"
        onClick={e => e.stopPropagation()}
      >
        <ErrorBoundary fallback={<div>{t('Error fetching similar charges')}</div>}>
          {fetching ? (
            <AccounterLoader />
          ) : tagIds || description ? (
            <RelayProvider>
              <SimilarChargesTable
                data={data?.similarChargesByBusiness ?? []}
                tagIds={tagIds}
                description={description}
                onOpenChange={onDialogChange}
                title={t('Similar Charges by Business')}
              />
            </RelayProvider>
          ) : null}
        </ErrorBoundary>
      </DialogContent>
    </Dialog>
  );
}
