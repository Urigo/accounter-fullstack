import { type ReactElement } from 'react';
import { FileText } from 'lucide-react';
import type { ChargeMatchCardFieldsFragment } from '../../gql/graphql.js';
import { ltr, t } from '../../i18n/index.js';
import { MatchReasons } from '../charge-matches/match-reasons.js';
import { FilePicture } from '../common/file-picture.js';
import { Score } from '../common/index.js';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '../ui/accordion.js';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card.js';
import { chargeDate } from './utils.js';

type Props = {
  charge: ChargeMatchCardFieldsFragment;
  /** Match confidence (0..1). When provided, a score badge is rendered */
  confidenceScore?: number;
  /** What the suggested charge has in common with the base charge, shown under the title */
  reasons?: readonly string[];
  title: string;
};

function Field({ label, value }: { label: string; value?: string | null }): ReactElement | null {
  if (!value) {
    return null;
  }
  return (
    <div className="flex flex-col">
      <span className="text-xs text-gray-500">{label}</span>
      <span className="text-sm font-medium">{value}</span>
    </div>
  );
}

export const ChargeDetailCard = ({
  charge,
  confidenceScore,
  reasons,
  title,
}: Props): ReactElement => {
  // Defensive fallbacks: keep the card robust even if a relation resolves empty/absent
  const additionalDocuments = charge.additionalDocuments ?? [];
  const transactions = charge.transactions ?? [];
  const miscExpenses = charge.miscExpenses ?? [];

  const documentWithImage = additionalDocuments.find(doc => doc.image);
  const documentTypes = [
    ...new Set(additionalDocuments.map(doc => doc.documentType).filter(Boolean)),
  ].join(', ');
  const hasExtensions = transactions.length > 0 || miscExpenses.length > 0;

  return (
    <Card data-testid="charge-detail-card">
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle className="text-base">{title}</CardTitle>
        {confidenceScore != null && (
          <div
            className="flex items-center gap-2"
            aria-label={t('Match confidence score: {score}%', {
              score: Math.round(confidenceScore * 100),
            })}
          >
            <Score value={Math.round(confidenceScore * 100)} size="sm" />
          </div>
        )}
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {reasons && <MatchReasons reasons={reasons} />}
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('Date')} value={chargeDate(charge)} />
          {/* Exact server-formatted amount with its currency symbol, no conversion */}
          <Field
            label={t('Amount')}
            value={charge.totalAmount && ltr(charge.totalAmount.formatted)}
          />
          <Field label={t('Counterparty')} value={charge.counterparty?.name} />
          <Field label={t('Document type')} value={documentTypes} />
        </div>
        <Field label={t('Description')} value={charge.userDescription} />

        {documentWithImage?.image ? (
          <a
            href={documentWithImage.file?.toString() ?? documentWithImage.image.toString()}
            target="_blank"
            rel="noreferrer"
          >
            <FilePicture
              src={documentWithImage.image.toString()}
              alt={t('Document preview')}
              className="max-h-56 w-auto rounded-md border object-contain"
              fallback={
                <span className="flex items-center gap-2 text-sm text-blue-700">
                  <FileText className="size-5" />
                  {t('Open File')}
                </span>
              }
            />
          </a>
        ) : (
          <p className="text-xs text-gray-400">{t('No document preview')}</p>
        )}

        {hasExtensions && (
          <Accordion type="single" collapsible>
            <AccordionItem value="more-details">
              <AccordionTrigger className="text-sm">{t('More Details')}</AccordionTrigger>
              <AccordionContent className="flex flex-col gap-3">
                {transactions.length > 0 && (
                  <div className="flex flex-col gap-1">
                    <span className="text-xs font-semibold text-gray-500">{t('Transactions')}</span>
                    <ul className="flex flex-col gap-1">
                      {transactions.map(transaction => (
                        <li key={transaction.id} className="flex justify-between gap-2 text-sm">
                          <span className="truncate">
                            {transaction.eventDate} · {transaction.sourceDescription}
                          </span>
                          <span className="shrink-0 font-medium">
                            <bdi dir="ltr">{transaction.amount.formatted}</bdi>
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {miscExpenses.length > 0 && (
                  <div className="flex flex-col gap-1">
                    <span className="text-xs font-semibold text-gray-500">
                      {t('Misc Expenses')}
                    </span>
                    <ul className="flex flex-col gap-1">
                      {miscExpenses.map(expense => (
                        <li key={expense.id} className="flex justify-between gap-2 text-sm">
                          <span className="truncate">
                            {expense.description ?? t('Misc expense')}
                          </span>
                          <span className="shrink-0 font-medium">
                            <bdi dir="ltr">{expense.amount.formatted}</bdi>
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </AccordionContent>
            </AccordionItem>
          </Accordion>
        )}
      </CardContent>
    </Card>
  );
};
