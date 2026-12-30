'use client';

import { useState, type ReactElement } from 'react';
import { AlertTriangle, ChevronDown, ChevronRight } from 'lucide-react';
import { Card } from '@/components/ui/card.js';
import { Currency } from '@/gql/graphql.js';
import { t } from '../../../../i18n/index.js';
import type { Record_annualRevenueRecord$key } from '../../../../relay/__generated__/Record_annualRevenueRecord.graphql.js';
import { AnnualRevenueRecord } from './record.js';
import { formatCurrency } from './utils.js';

type UnattributedProps = {
  revenueIls: number;
  revenueUsd: number;
  records: Array<{ id: string; data: Record_annualRevenueRecord$key }>;
};

/** Revenue that is part of the total but has no single customer to attribute it to. */
export const AnnualRevenueUnattributed = ({
  revenueIls,
  revenueUsd,
  records,
}: UnattributedProps): ReactElement => {
  const [expanded, setExpanded] = useState<boolean>(false);

  return (
    <Card className="border border-amber-500/60 bg-amber-500/5">
      <button
        onClick={() => setExpanded(prev => !prev)}
        className="w-full px-4 py-2 hover:bg-accent/5 transition-colors flex items-center justify-between"
      >
        <div className="flex items-center gap-2 flex-1">
          {expanded ? (
            <ChevronDown className="size-5 text-muted-foreground flex-shrink-0" />
          ) : (
            <ChevronRight className="size-5 text-muted-foreground flex-shrink-0 rtl:rotate-180" />
          )}
          <AlertTriangle className="size-5 text-amber-600 flex-shrink-0" />
          <div className="text-start">
            <p className="font-semibold text-foreground text-lg">{t('Unattributed')}</p>
            <p className="text-sm text-muted-foreground">
              {records.length === 1
                ? t('1 record with no single customer (included in the total, in no country)')
                : t(
                    '{count} records with no single customer (included in the total, in no country)',
                    {
                      count: records.length,
                    },
                  )}
            </p>
          </div>
        </div>

        <div className="text-end flex-shrink-0">
          <p className="font-semibold text-foreground">
            <bdi dir="ltr">{formatCurrency(revenueIls, Currency.Ils)}</bdi>
          </p>
          <p className="text-xs text-muted-foreground">
            <bdi dir="ltr">{formatCurrency(revenueUsd, Currency.Usd)}</bdi>
          </p>
        </div>
      </button>

      {expanded && (
        <div className="border-t border-border">
          <div className="space-y-2 p-3 bg-muted/30">
            {records.map(record => (
              <AnnualRevenueRecord key={record.id} recordData={record.data} />
            ))}
          </div>
        </div>
      )}
    </Card>
  );
};
