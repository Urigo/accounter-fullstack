import type { TaxFormDraft, TaxFormFinal } from '../../../__generated__/types.js';
import type { TaxFormKey } from '../types.js';

const idOf = ({ ownerId, form, year }: TaxFormKey, copy: 'draft' | 'final') =>
  `${ownerId}:${form}:${year}:${copy}`;

export const taxFormDraftToGql = (
  key: TaxFormKey,
  { savedAt }: Pick<TaxFormDraft, 'savedAt'>,
): TaxFormDraft => ({ id: idOf(key, 'draft'), savedAt });

export const taxFormFinalToGql = (
  key: TaxFormKey,
  { finalizedAt, reason, fileHash }: Pick<TaxFormFinal, 'finalizedAt' | 'reason' | 'fileHash'>,
): TaxFormFinal => ({ id: idOf(key, 'final'), finalizedAt, reason, fileHash });
