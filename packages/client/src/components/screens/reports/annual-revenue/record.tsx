'use client';

import { type ReactElement } from 'react';
import { graphql, useFragment } from 'react-relay';
import { Link } from 'react-router';
import { Currency } from '@/gql/graphql.js';
import { ROUTES } from '@/router/routes.js';
import type {
  Record_annualRevenueRecord$data,
  Record_annualRevenueRecord$key,
} from '../../../../relay/__generated__/Record_annualRevenueRecord.graphql.js';
import { formatCurrency } from './utils.js';

const annualRevenueRecordFragment = graphql`
  fragment Record_annualRevenueRecord on AnnualRevenueReportClientRecord {
    id
    revenueLocal {
      raw
      formatted
      currency
    }
    revenueDefaultForeign {
      raw
      formatted
      currency
    }
    revenueOriginal {
      raw
      formatted
      currency
    }
    chargeId
    date
    description
    reference
  }
`;

type Record = {
  id: string;
  chargeId: string;
  date: string;
  description: string;
  reference: string;
  amountILS: number;
  amountUSD: number;
  originalAmount: string;
};

function recordFromFragment(fragment: Record_annualRevenueRecord$data): Record {
  return {
    id: fragment.id,
    chargeId: fragment.chargeId,
    date: fragment.date,
    description: fragment.description ?? '',
    reference: fragment.reference ?? '',
    amountILS: fragment.revenueLocal.raw,
    amountUSD: fragment.revenueDefaultForeign.raw,
    originalAmount: fragment.revenueOriginal.formatted,
  };
}

export const AnnualRevenueRecord = ({
  recordData,
}: {
  recordData: Record_annualRevenueRecord$key;
}): ReactElement => {
  const recordFragment = useFragment(annualRevenueRecordFragment, recordData);
  const record = recordFromFragment(recordFragment);

  return (
    <div className="p-2 bg-background rounded-lg border border-border/30 text-sm">
      <Link
        to={ROUTES.CHARGES.DETAIL(record.chargeId)}
        target="_blank"
        rel="noreferrer"
        onClick={event => event.stopPropagation()}
        className="flex items-start justify-between gap-2"
      >
        <div className="flex-1">
          <p className="font-medium text-foreground">{record.reference}</p>
          <p className="font-medium text-foreground">{record.description}</p>
          <div className="flex gap-4 mt-1 text-xs text-muted-foreground">
            <span>{record.chargeId}</span>
            <span>{record.date}</span>
          </div>
        </div>
        <div className="invisible md:visible md:text-end flex-shrink-0">
          <p className="text-sm font-medium text-foreground">
            <bdi dir="ltr">{formatCurrency(record.amountILS, Currency.Ils)}</bdi>
          </p>
          <p className="text-xs text-muted-foreground">
            <bdi dir="ltr">{formatCurrency(record.amountUSD, Currency.Usd)}</bdi>
          </p>
          <p className="text-xs text-muted-foreground">
            <bdi dir="ltr">{record.originalAmount}</bdi>
          </p>
        </div>
        <div className="md:invisible ms-2 text-end">
          <p className="text-xs font-medium text-foreground">
            <bdi dir="ltr">{formatCurrency(record.amountILS, Currency.Ils)}</bdi>
          </p>
        </div>
      </Link>
    </div>
  );
};
