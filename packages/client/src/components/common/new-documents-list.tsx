import type { ReactElement } from 'react';
import { Link } from 'react-router';
import { ROUTES } from '@/router/routes.js';
import { t } from '../../i18n/index.js';

/** A document that was just added, as the mutations that add documents select it. */
export type NewDocument = {
  readonly id: string;
  readonly charge?: {
    readonly id: string;
    readonly userDescription?: string | null;
    readonly counterparty?: { readonly name: string } | null;
  } | null;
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
          <Link
            key={doc.id}
            to={ROUTES.CHARGES.DETAIL(doc.charge!.id)}
            target="_blank"
            rel="noreferrer"
            onClick={event => event.stopPropagation()}
            className="inline-flex items-center font-semibold"
          >
            {`${doc.charge!.counterparty?.name ?? t('Unknown')} - ${doc.charge!.userDescription}`}
          </Link>
        ))}
    </div>
  );
};
