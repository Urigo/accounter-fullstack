import type { ReactElement, ReactNode } from 'react';
import { ArrowRight, Minus, TrendingDown, TrendingUp } from 'lucide-react';
import type { PriceIndexMode } from '../../../gql/schema-types.js';
import {
  formatStringifyAmount,
  formatTimelessDate,
  type TimelessDateString,
} from '../../../helpers/index.js';
import { ltr, t } from '../../../i18n/index.js';
import { cn } from '../../../lib/utils.js';
import type { PriceIndexCalculatorLinkageQuery$data } from '../../../relay/__generated__/PriceIndexCalculatorLinkageQuery.graphql.js';
import { AccounterBarSpinner } from '../../ui/accounter-spinner.js';
import { Alert, AlertDescription, AlertTitle } from '../../ui/alert.js';
import { Badge } from '../../ui/badge.js';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../ui/card.js';
import {
  formatPeriod,
  formatShekels,
  formatSignedPercent,
  PRICE_INDEX_MODE_LABELS,
  type CalculatorInput,
} from './helpers.js';

type Linkage = PriceIndexCalculatorLinkageQuery$data['priceIndexLinkage'];
type IndexValue = Linkage['fromIndex'];

function Stat({
  label,
  value,
  className,
}: {
  label: string;
  value: ReactNode;
  className?: string;
}): ReactElement {
  return (
    <div className="rounded-lg border p-3">
      <div className="text-xs font-medium text-gray-500">{label}</div>
      <div className={cn('mt-1 text-lg font-semibold tabular-nums', className)}>{value}</div>
    </div>
  );
}

function IndexPoint({
  title,
  index,
  date,
  mode,
}: {
  title: string;
  index: IndexValue;
  date: TimelessDateString;
  mode: PriceIndexMode;
}): ReactElement {
  return (
    <div className="flex flex-col gap-1 rounded-lg bg-gray-50 p-4 ">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium uppercase tracking-wide text-gray-500">{title}</span>
        <Badge variant="outline">{PRICE_INDEX_MODE_LABELS[mode].label}</Badge>
      </div>
      <div className="text-xl font-semibold">{formatPeriod(index.period)}</div>
      <div className="text-sm tabular-nums">
        <span className="font-medium">
          <bdi dir="ltr">{formatStringifyAmount(index.value, 1)}</bdi>
        </span>{' '}
        <span className="text-gray-500">{t('points · base {base}', { base: index.base })}</span>
      </div>
      {index.base !== index.latestBase && (
        <div className="text-sm tabular-nums text-gray-500">
          {t('{value} in base {base}', {
            value: ltr(formatStringifyAmount(index.valueInLatestBase, 2)),
            base: index.latestBase,
          })}
        </div>
      )}
      <div className="text-xs text-gray-500">
        {t('For {date} · published {published}', {
          date: formatTimelessDate(date, 'dd/MM/yyyy'),
          published: formatTimelessDate(index.publishedOn, 'dd/MM/yyyy'),
        })}
      </div>
    </div>
  );
}

type Props = {
  linkage?: Linkage;
  input: CalculatorInput;
  fetching: boolean;
  errorMessage?: string;
  className?: string;
};

export function LinkageResult({
  linkage,
  input,
  fetching,
  errorMessage,
  className,
}: Props): ReactElement {
  let content: ReactElement;
  if (fetching) {
    content = <AccounterBarSpinner className="my-12 self-center" />;
  } else if (errorMessage) {
    content = (
      <Alert variant="destructive">
        <AlertTitle>{t('Cannot link this amount')}</AlertTitle>
        <AlertDescription>{errorMessage}</AlertDescription>
      </Alert>
    );
  } else if (linkage) {
    const difference = Number(linkage.linkageDifference.toFixed(2));
    const TrendIcon = difference > 0 ? TrendingUp : difference < 0 ? TrendingDown : Minus;
    const trendColor = difference > 0 ? 'text-green-700 ' : difference < 0 ? 'text-red-700 ' : '';

    content = (
      <div className="flex flex-col gap-6">
        <div>
          <div className="text-sm text-gray-500">{t('Linked amount')}</div>
          <div className="mt-1 text-4xl font-bold tracking-tight tabular-nums">
            <bdi dir="ltr">{formatShekels(linkage.linkedAmount)}</bdi>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-gray-500">
            <span className="tabular-nums">
              <bdi dir="ltr">{formatShekels(linkage.amount)}</bdi>
            </span>
            <span>
              {t('on {date}', { date: formatTimelessDate(input.fromDate, 'dd/MM/yyyy') })}
            </span>
            <ArrowRight className="size-4 rtl:rotate-180" aria-label={t('to')} />
            <span>{formatTimelessDate(input.toDate, 'dd/MM/yyyy')}</span>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Stat
            label={t('Linkage difference')}
            className={trendColor}
            value={
              <span className="inline-flex items-center gap-1.5">
                <TrendIcon className="size-4" aria-hidden />
                <bdi dir="ltr">{formatShekels(linkage.linkageDifference, { signed: true })}</bdi>
              </span>
            }
          />
          <Stat label={t('Index change')} value={ltr(formatSignedPercent(linkage.changePercent))} />
          <Stat label={t('Ratio')} value={ltr(formatStringifyAmount(linkage.ratio, 4))} />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <IndexPoint
            title={t('From index')}
            index={linkage.fromIndex}
            date={input.fromDate}
            mode={input.fromMode}
          />
          <IndexPoint
            title={t('To index')}
            index={linkage.toIndex}
            date={input.toDate}
            mode={input.toMode}
          />
        </div>
      </div>
    );
  } else {
    content = (
      <p className="my-12 text-center text-sm text-gray-500">
        {t('Enter an amount and two dates, then calculate.')}
      </p>
    );
  }

  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle>{t('Result')}</CardTitle>
        <CardDescription>{t('Values are rounded for display only')}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col">{content}</CardContent>
    </Card>
  );
}
