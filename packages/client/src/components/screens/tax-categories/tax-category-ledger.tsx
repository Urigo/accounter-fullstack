import type { ReactElement } from 'react';
import { useParams } from 'react-router-dom';
import { BusinessLedgerRecordsSingle } from '../../business-ledger/business-ledger-single.js';

/**
 * The full-screen ledger summary of a tax category. It is the business one, which works for any
 * financial entity id, with the id taken from this route's param.
 */
export const TaxCategoryLedger = (): ReactElement => {
  const { taxCategoryId } = useParams<{ taxCategoryId: string }>();

  return <BusinessLedgerRecordsSingle businessId={taxCategoryId} />;
};
