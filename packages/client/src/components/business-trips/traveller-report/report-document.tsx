import type { ReactElement, ReactNode } from 'react';
import { BusinessTripKind, Currency } from '../../../gql/schema-types.js';
import {
  daysLabel,
  nightsLabel,
  privateDaysLabel,
  TRIP_CATEGORY_LABELS,
} from '../../../helpers/business-trips.js';
import { currencyCodeToSymbol, formatAmountWithCurrency } from '../../../helpers/currency.js';
import { formatTimelessDate, type TimelessDateString } from '../../../helpers/dates.js';
import { inOneLine, t } from '../../../i18n/index.js';
import type { TravellerReportQuery$data } from '../../../relay/__generated__/TravellerReportQuery.graphql.js';
import { SummaryTable } from '../../common/business-trip-report/parts/summary-table.js';
import { FormSheet } from '../../screens/reports/tax-form-print-kit/index.js';
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '../../ui/table.js';
import { daysBetween, expenseLines, type ExpenseLine } from './expense-lines.js';

type Trip = NonNullable<TravellerReportQuery$data['businessTrip']>;
type Traveller = Trip['attendees'][number];

const formatDate = (date: string): string => formatTimelessDate(date as TimelessDateString);

/** Smaller cells, so the nine columns of the summary fit on the paper */
const DENSE_TABLE =
  'text-xs [&_td]:px-1 [&_td]:py-1 [&_td:first-child]:whitespace-normal [&_th]:h-8 [&_th]:px-1 [&_th]:whitespace-normal';

/** The papers the tax authority may ask for with the report of a trip abroad */
const PAPERS = [
  t('Invoice of the flight ticket'),
  t('Boarding passes'),
  t('Hotel receipts'),
  t('Car rental and fuel receipts'),
  t('Tickets to an exhibition or a conference'),
  t('Brochures and business cards collected'),
  t('Agreements and orders signed on the trip'),
  t('Import and export invoices'),
  t('List of the customers and suppliers met'),
];

/** The report of one traveller's trip abroad, to print, sign and keep with the receipts */
export function ReportDocument({
  trip,
  traveller,
}: {
  trip: Trip;
  traveller: Traveller;
}): ReactElement {
  const { summary } = traveller;
  const isEvent = trip.kind === BusinessTripKind.Welfare;
  const lines = expenseLines(trip, traveller.id);
  const nights = summary.rows.find(({ type }) => type === 'ACCOMMODATION')?.quantity ?? 0;
  const localCurrency = summary.rows[0]?.totalLocalCurrency?.currency ?? Currency.Ils;

  return (
    <FormSheet testId="traveller-report" inInterfaceLanguage>
      <header className="mb-5 flex items-start justify-between gap-4 border-b border-gray-900 pb-3">
        <div>
          <h2 className="text-xl font-bold">
            {isEvent ? t('Report of an event for the employees') : t('Report of a trip abroad')}
          </h2>
          <p className="mt-0.5 text-base">{trip.owner.name}</p>
        </div>
        <p className="text-end text-sm text-gray-600">
          {t('Number of the trip')}
          <bdi className="block text-base font-medium text-gray-900">
            {traveller.travelNumber ?? trip.name}
          </bdi>
        </p>
      </header>

      <dl className="mb-6 grid grid-cols-2 gap-x-8 gap-y-1.5 text-sm">
        <Fact label={t('Traveller')}>{traveller.name}</Fact>
        <Fact label={t('Role')}>{traveller.jobTitle}</Fact>
        <Fact label={t('Main country')}>
          {[trip.destinationCity, trip.destination?.name].filter(Boolean).join(', ')}
        </Fact>
        <Fact label={t('Dates')}>
          {traveller.arrivalDate && traveller.departureDate && (
            <bdi>
              {`${formatDate(traveller.arrivalDate)} – ${formatDate(traveller.departureDate)}`}
            </bdi>
          )}
        </Fact>
        <Fact label={t('Length')}>{lengthLabel(traveller, nights)}</Fact>
        {!isEvent && (
          <Fact label={t('Higher ceilings')}>{ceilingsLabel(summary.ceilingIncrease)}</Fact>
        )}
        {localCurrency !== Currency.Usd && (
          <Fact label={t('Dollar rate')}>
            {summary.usdRate != null && (
              <bdi dir="ltr">
                {currencyCodeToSymbol(localCurrency)} {summary.usdRate.toFixed(3)}
              </bdi>
            )}
          </Fact>
        )}
        {!isEvent && <Fact label={t('Lodging claimed')}>{nights > 0 ? t('Yes') : t('No')}</Fact>}
        <Fact label={t('What the trip is for')} wide>
          {trip.purpose}
        </Fact>
      </dl>

      {trip.stops.length > 0 && (
        <Section title={t('Stops')}>
          <Table className={DENSE_TABLE}>
            <TableHeader>
              <TableRow>
                <TableHead>{t('Place')}</TableHead>
                <TableHead>{t('From')}</TableHead>
                <TableHead>{t('Until')}</TableHead>
                <TableHead>{t('Business days')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {trip.stops.map(stop => (
                <TableRow key={stop.id}>
                  <TableCell>{[stop.city, stop.country.name].filter(Boolean).join(', ')}</TableCell>
                  <TableCell>
                    <bdi>{formatDate(stop.fromDate)}</bdi>
                  </TableCell>
                  <TableCell>
                    <bdi>{formatDate(stop.toDate)}</bdi>
                  </TableCell>
                  <TableCell>
                    {stop.businessDays ?? daysBetween(stop.fromDate, stop.toDate)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Section>
      )}

      <Section title={isEvent ? t('What it cost') : t('What is recognised for tax')}>
        <SummaryTable rows={summary.rows} capped={!isEvent} asCosts className={DENSE_TABLE} />
      </Section>

      <Section title={t('The expenses')} splits>
        <LinesTable lines={lines} />
      </Section>

      {!isEvent && (
        <Section title={t('Attached to this report')}>
          <ul className="grid grid-cols-2 gap-x-8 gap-y-1 text-sm">
            {PAPERS.map(paper => (
              <li key={paper} className="flex gap-2">
                <span aria-hidden>☐</span>
                {paper}
              </li>
            ))}
          </ul>
        </Section>
      )}

      <footer className="mt-10 grid break-inside-avoid grid-cols-3 gap-8 text-sm">
        <SignatureLine label={t('Date')} />
        <SignatureLine label={t('Signature of the traveller')} />
        <SignatureLine label={t('Signature of the manager')} />
      </footer>
    </FormSheet>
  );
}

function ceilingsLabel(increase: number | null | undefined): string {
  if (increase == null) {
    return '';
  }
  const percent = Math.round(increase * 1000) / 10;
  return percent > 0 ? t('Yes, {percent}% higher', { percent }) : t('No');
}

function lengthLabel(
  { arrivalDate, departureDate, privateDays }: Traveller,
  nights: number,
): string {
  return inOneLine([
    arrivalDate && departureDate && daysLabel(daysBetween(arrivalDate, departureDate)),
    nights > 0 && nightsLabel(nights),
    privateDays > 0 && privateDaysLabel(privateDays),
  ]);
}

function LinesTable({ lines }: { lines: ExpenseLine[] }): ReactElement {
  const costs = lines.map(({ cost }) => cost).filter(cost => cost !== null);
  return (
    <Table className={DENSE_TABLE}>
      <TableHeader>
        <TableRow>
          <TableHead>{t('Date')}</TableHead>
          <TableHead>{t('What it was')}</TableHead>
          <TableHead>{t('Paid by')}</TableHead>
          <TableHead className="text-end rtl:text-start">{t('Paid')}</TableHead>
          <TableHead className="text-end rtl:text-start">{t('Part of the traveller')}</TableHead>
          <TableHead className="text-end rtl:text-start">
            {t('Cost {currency}', { currency: currencyCodeToSymbol(Currency.Usd) })}
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {lines.map(line => (
          <TableRow key={line.id} className="break-inside-avoid">
            <TableCell>{line.date && <bdi>{formatDate(line.date)}</bdi>}</TableCell>
            <TableCell className="whitespace-normal">
              {inOneLine([TRIP_CATEGORY_LABELS[line.category], line.details])}
            </TableCell>
            <TableCell className="whitespace-normal">{line.paidBy}</TableCell>
            <TableCell className="text-end rtl:text-start">
              {line.paid && (
                <bdi dir="ltr">{formatAmountWithCurrency(line.paid.raw, line.paid.currency)}</bdi>
              )}
            </TableCell>
            <TableCell className="text-end rtl:text-start">
              <bdi dir="ltr">{`${Math.round(line.portion * 1000) / 10}%`}</bdi>
            </TableCell>
            <TableCell className="text-end rtl:text-start">
              {line.cost && (
                <bdi dir="ltr">{formatAmountWithCurrency(line.cost.raw, line.cost.currency)}</bdi>
              )}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
      {costs.length > 0 && (
        <TableFooter>
          <TableRow className="font-semibold">
            <TableCell colSpan={5}>{t('Total')}</TableCell>
            <TableCell className="text-end rtl:text-start">
              <bdi dir="ltr">
                {formatAmountWithCurrency(
                  costs.reduce((sum, { raw }) => sum + raw, 0),
                  costs[0].currency,
                )}
              </bdi>
            </TableCell>
          </TableRow>
        </TableFooter>
      )}
    </Table>
  );
}

function Section({
  title,
  splits = false,
  children,
}: {
  title: string;
  /** Whether it may go on to the next page */
  splits?: boolean;
  children: ReactNode;
}): ReactElement {
  return (
    <section className={splits ? 'mb-6' : 'mb-6 break-inside-avoid'}>
      <h3 className="mb-2 break-after-avoid text-sm font-bold">{title}</h3>
      {children}
    </section>
  );
}

function Fact({
  label,
  wide = false,
  children,
}: {
  label: string;
  wide?: boolean;
  children: ReactNode;
}): ReactElement {
  return (
    <div className={wide ? 'col-span-2 flex gap-2' : 'flex gap-2'}>
      <dt className="w-32 shrink-0 text-gray-600">{label}</dt>
      <dd className="min-w-0 flex-1 font-medium">{children || '–'}</dd>
    </div>
  );
}

function SignatureLine({ label }: { label: string }): ReactElement {
  return <div className="border-t border-gray-900 pt-1 text-gray-600">{label}</div>;
}
