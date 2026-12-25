import type { ReactElement } from 'react';
import { ExternalLink, TriangleAlert } from 'lucide-react';
import { Link } from 'react-router';
import { ROUTES } from '@/router/routes.js';
import type { DocumentType } from '../../../gql/graphql.js';
import {
  formatTimelessDate,
  getDocumentNameFromType,
  type TimelessDateString,
} from '../../../helpers/index.js';
import { t } from '../../../i18n/index.js';
import { cn } from '../../../lib/utils.js';
import { Popover, PopoverContent, PopoverTrigger } from '../../ui/popover.js';

/**
 * A document that looks like the same paper as the one it is listed on, as
 * `Document.possibleDuplicates` gives it. The urql fragment of the documents table and the Relay
 * upload mutations both select this shape, so the reasons are plain strings here:
 *
 * ```graphql
 * possibleDuplicates {
 *   reasons
 *   document {
 *     id
 *     documentType
 *     charge { id }
 *     ... on FinancialDocument { serialNumber date amount { formatted } }
 *   }
 * }
 * ```
 */
export type PossibleDuplicate = {
  readonly reasons: readonly string[];
  readonly document: {
    readonly id: string;
    readonly documentType?: DocumentType | string | null;
    readonly charge?: { readonly id: string } | null;
    readonly serialNumber?: string | null;
    readonly date?: TimelessDateString | string | null;
    readonly amount?: { readonly formatted: string } | null;
  };
};

function reasonLabel(reason: string): string {
  switch (reason) {
    case 'SAME_FILE':
      return t('Same file');
    case 'SAME_SERIAL_NUMBER':
      return t('Same issuer and serial number');
    case 'SAME_AMOUNT_AND_DATE':
      return t('Same issuer, amount and date');
    default:
      // a reason this build does not know yet
      return t('Looks like the same document');
  }
}

function documentName({ documentType }: PossibleDuplicate['document']): string {
  try {
    return documentType ? getDocumentNameFromType(documentType as DocumentType) : t('Document');
  } catch {
    return t('Document');
  }
}

type ListProps = {
  duplicates: readonly PossibleDuplicate[];
  className?: string;
};

/**
 * The possible duplicates of one document: what each is, why it matched, and a link to the charge
 * it is on. It only informs: which of the two to keep is the reader's call.
 */
export function PossibleDuplicatesList({ duplicates, className }: ListProps): ReactElement {
  return (
    <ul className={cn('flex flex-col gap-2', className)}>
      {duplicates.map(({ document, reasons }) => {
        const details = [
          document.serialNumber || null,
          document.date ? formatTimelessDate(document.date as TimelessDateString) : null,
          document.amount?.formatted ?? null,
        ].filter(Boolean);
        return (
          <li key={document.id} className="flex flex-col gap-0.5 text-sm">
            <span className="font-medium">
              {documentName(document)}
              {details.length > 0 && (
                <>
                  {/* A space, not a margin: the details are numbers, so the <bdi> is left-to-right
                      even on a Hebrew page and its inline-start margin would sit on the far side. */}{' '}
                  <bdi className="font-normal text-gray-700">{details.join(' · ')}</bdi>
                </>
              )}
            </span>
            <span className="text-xs text-gray-600">{reasons.map(reasonLabel).join(', ')}</span>
            {document.charge ? (
              <Link
                to={ROUTES.CHARGES.DETAIL(document.charge.id)}
                target="_blank"
                rel="noreferrer"
                onClick={event => event.stopPropagation()}
                className="inline-flex w-fit items-center gap-1 text-xs font-medium text-blue-700 hover:underline"
              >
                {t('Open the charge of the other document')}
                <ExternalLink className="size-3" />
              </Link>
            ) : (
              <span className="text-xs text-gray-600">
                {t('The other document is not on a charge')}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

type BadgeProps = {
  /** Absent while the document's fields are still arriving. */
  duplicates?: readonly PossibleDuplicate[] | null;
};

/**
 * The warning on a listed document that looks like a duplicate of another one: a badge that opens
 * the list of the others. Renders nothing for a document with none.
 */
export function PossibleDuplicatesBadge({ duplicates }: BadgeProps): ReactElement | null {
  if (!duplicates?.length) {
    return null;
  }
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          onClick={event => event.stopPropagation()}
          className="inline-flex w-fit items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-xs font-medium whitespace-nowrap text-amber-900 hover:bg-amber-100"
        >
          <TriangleAlert className="size-3" />
          {t('Possible duplicate')}
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="flex w-80 flex-col gap-3"
        onClick={event => event.stopPropagation()}
      >
        <div className="flex flex-col gap-1">
          <p className="text-sm font-semibold">
            {duplicates.length === 1
              ? t('This document may be stored twice')
              : t('This document may be stored more than once')}
          </p>
          <p className="text-xs text-gray-600">
            {t(
              'An invoice that is booked twice has its VAT claimed twice. Compare the documents and delete the one that is not needed.',
            )}
          </p>
        </div>
        <PossibleDuplicatesList duplicates={duplicates} />
      </PopoverContent>
    </Popover>
  );
}
