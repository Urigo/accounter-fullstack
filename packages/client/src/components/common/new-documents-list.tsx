import type { ReactElement } from 'react';
import { TriangleAlert } from 'lucide-react';
import { Link } from 'react-router';
import { ROUTES } from '@/router/routes.js';
import { t } from '../../i18n/index.js';
import { PossibleDuplicatesList, type PossibleDuplicate } from './documents/possible-duplicates.js';

/** A document that was just added, as the mutations that add documents select it. */
export type NewDocument = {
  readonly id: string;
  readonly charge?: {
    readonly id: string;
    readonly userDescription?: string | null;
    readonly counterparty?: { readonly name: string } | null;
  } | null;
  /** Documents already stored that look like the same paper; the upload went through all the same. */
  readonly possibleDuplicates?: readonly PossibleDuplicate[] | null;
};

export interface Props {
  data: readonly NewDocument[];
}

export const NewDocumentsList = ({ data }: Props): ReactElement => {
  return (
    <div className="flex flex-col gap-4 mt-5">
      {data
        .filter(({ charge }) => charge)
        .map(doc => (
          <div key={doc.id} className="flex flex-col gap-2">
            <Link
              to={ROUTES.CHARGES.DETAIL(doc.charge!.id)}
              target="_blank"
              rel="noreferrer"
              onClick={event => event.stopPropagation()}
              className="inline-flex items-center font-semibold"
            >
              {`${doc.charge!.counterparty?.name ?? t('Unknown')} - ${doc.charge!.userDescription}`}
            </Link>
            {!!doc.possibleDuplicates?.length && (
              <div
                role="alert"
                className="flex flex-col gap-2 rounded-md border border-amber-300 bg-amber-50 p-2 text-amber-950"
              >
                <span className="inline-flex items-center gap-1 text-sm font-semibold">
                  <TriangleAlert className="size-4 shrink-0" />
                  {t('Possible duplicate: this document may already be stored')}
                </span>
                <PossibleDuplicatesList duplicates={doc.possibleDuplicates} />
              </div>
            )}
          </div>
        ))}
    </div>
  );
};
