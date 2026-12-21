import { useCallback, useEffect, useMemo, useState, type ReactElement } from 'react';
import { Info, Save, TriangleAlert } from 'lucide-react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from 'urql';
import {
  SecuritiesYearEndPricesScreenDocument,
  type SecuritiesYearEndPricesScreenQuery,
} from '../../../../gql/graphql.js';
import { useSetSecuritiesYearEndPrices } from '../../../../hooks/use-set-securities-year-end-prices.js';
import {
  confirmDiscardUnsavedChanges,
  useUnsavedChangesGuard,
} from '../../../../hooks/use-unsaved-changes-guard.js';
import { SUPPRESS_ERROR_TOAST_CONTEXT } from '../../../../providers/urql-error-handler.js';
import { ROUTES } from '../../../../router/routes.js';
import { PageLayout } from '../../../layout/page-layout.js';
import { AccounterBarSpinner } from '../../../ui/accounter-spinner.js';
import { Alert, AlertDescription, AlertTitle } from '../../../ui/alert.js';
import { Badge } from '../../../ui/badge.js';
import { Button } from '../../../ui/button.js';
import { Input } from '../../../ui/input.js';
import { Label } from '../../../ui/label.js';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../ui/select.js';
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../ui/table.js';
import {
  assessPriceSourcesDeviation,
  changedPrices,
  formatMoney,
  formatShare,
  parsePriceDraft,
  resolveYearEndPricesYear,
  selectableYearEndPricesYears,
  type PriceRow,
} from './helpers.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query SecuritiesYearEndPricesScreen($year: Int!) {
    securitiesYearEndPrices(year: $year) {
      year
      date
      localCurrency
      holdings {
        id
        security {
          id
          isin
          symbol
          business {
            id
            name
          }
        }
        units
        currency
        cost {
          raw
          formatted
        }
        price {
          raw
          formatted
        }
        bankPrice {
          raw
          formatted
          currency
        }
        bankPriceDate
        bankPriceIssue
        eodPrice {
          raw
          formatted
          currency
        }
        eodPriceDate
        eodPriceSymbol
        eodPriceIssue
        priceSourcesDeviation
        exchangeRate
        issue
      }
    }
  }
`;

type Holding = SecuritiesYearEndPricesScreenQuery['securitiesYearEndPrices']['holdings'][number];

/** The bank's price, when the charge would measure the holding at it: in the holding's currency */
function usableBankPrice(holding: Holding): number | null {
  return holding.bankPrice && holding.bankPrice.currency === holding.currency
    ? holding.bankPrice.raw
    : null;
}

/**
 * The market-data provider's close, when the charge would measure the holding at it for want of a
 * bank price: in the holding's currency
 */
function usableEodPrice(holding: Holding): number | null {
  return holding.eodPrice && holding.eodPrice.currency === holding.currency
    ? holding.eodPrice.raw
    : null;
}

/**
 * A holding as the screen measures it: at the typed price, else the saved one, else the bank's,
 * else the market-data provider's close
 */
type MeasuredHolding = {
  /** The price field's text */
  text: string;
  parsed: ReturnType<typeof parsePriceDraft>;
  bankPrice: number | null;
  /** The provider's close, used only without a bank price */
  eodPrice: number | null;
  /** The price the charge falls back on with none typed: the bank's, else the provider's */
  fallbackPrice: number | null;
  /** In the holding currency */
  fairValue: number | null;
  unrealized: number | null;
  /** At the 31/12 rate, in the local currency */
  fairValueLocal: number | null;
  unrealizedLocal: number | null;
};

function measureHolding(holding: Holding, draft: string | undefined): MeasuredHolding {
  const text = draft ?? (holding.price ? String(holding.price.raw) : '');
  const parsed = parsePriceDraft(text);
  const { currency, units, exchangeRate } = holding;
  const bankPrice = usableBankPrice(holding);
  const eodPrice = usableEodPrice(holding);
  // with no price typed, the charge falls back on the bank's, then on the provider's close
  const fallbackPrice = bankPrice ?? eodPrice;
  const price = typeof parsed === 'number' ? parsed : parsed === null ? fallbackPrice : null;
  const fairValue = currency && units != null && price != null ? units * price : null;
  const unrealized = fairValue != null && holding.cost ? fairValue - holding.cost.raw : null;
  const toLocal = (amount: number | null) =>
    amount == null || exchangeRate == null ? null : amount * exchangeRate;
  return {
    text,
    parsed,
    bankPrice,
    eodPrice,
    fallbackPrice,
    fairValue,
    unrealized,
    fairValueLocal: toLocal(fairValue),
    unrealizedLocal: toLocal(unrealized),
  };
}

/** The rates of the holding currencies other than the local one, for the note above the table */
function describeRates(holdings: readonly Holding[], localCurrency: string): string {
  const rates = new Map<string, number>();
  for (const { currency, exchangeRate } of holdings) {
    if (currency && currency !== localCurrency && exchangeRate != null) {
      rates.set(currency, exchangeRate);
    }
  }
  return [...rates]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(
      ([currency, rate]) =>
        `${currency} ${rate.toLocaleString(undefined, { maximumFractionDigits: 6 })}`,
    )
    .join(' · ');
}

// The page shows its own errors inline: skip the client-wide error toast
const QUERY_CONTEXT = SUPPRESS_ERROR_TOAST_CONTEXT;

/**
 * The 31/12 prices of every Marketable security held at the end of a year, entered in one place for
 * the year-end securities fair value charge. The year lives in the URL (`?year=`), so the charge's
 * errors can link to the year they need. The server lists the active business's holdings.
 */
export function SecuritiesYearEndPrices(): ReactElement {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const yearParam = searchParams.get('year');
  const year = resolveYearEndPricesYear(yearParam);

  // A missing or invalid `?year=` falls back to a year: show it in the URL
  useEffect(() => {
    if (yearParam !== String(year)) {
      navigate(ROUTES.SECURITIES_YEAR_END_PRICES(year), { replace: true });
    }
  }, [yearParam, year, navigate]);

  const [{ data, fetching, error }, refetch] = useQuery({
    query: SecuritiesYearEndPricesScreenDocument,
    variables: { year },
    context: QUERY_CONTEXT,
  });
  // urql keeps the previous result while another year loads: never show one year as another
  const report =
    data?.securitiesYearEndPrices.year === year ? data.securitiesYearEndPrices : undefined;
  const holdings = useMemo(() => report?.holdings ?? [], [report]);

  // typed prices by security id; a security with no entry shows its saved price
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  useEffect(() => setDrafts({}), [year]);

  const rows = useMemo<PriceRow[]>(
    () =>
      holdings.map(holding => ({
        securityId: holding.id,
        currency: holding.currency ?? null,
        savedPrice: holding.price?.raw ?? null,
      })),
    [holdings],
  );
  const { changes, invalid } = useMemo(() => changedPrices(rows, drafts), [rows, drafts]);
  useUnsavedChangesGuard(
    changes.length > 0 || invalid.length > 0,
    'You have unsaved year-end prices. Discard them and leave?',
  );
  const missingCount = holdings.filter(
    holding =>
      holding.currency &&
      !holding.price &&
      usableBankPrice(holding) == null &&
      usableEodPrice(holding) == null,
  ).length;
  const measured = useMemo(
    () => holdings.map(holding => measureHolding(holding, drafts[holding.id])),
    [holdings, drafts],
  );
  const totals = useMemo(() => {
    let fairValueLocal = 0;
    let unrealizedLocal = 0;
    let unvalued = 0;
    for (const row of measured) {
      if (row.fairValueLocal == null) {
        unvalued += 1;
        continue;
      }
      fairValueLocal += row.fairValueLocal;
      unrealizedLocal += row.unrealizedLocal ?? 0;
    }
    return { fairValueLocal, unrealizedLocal, unvalued };
  }, [measured]);
  const localCurrency = report?.localCurrency;
  const rates = localCurrency ? describeRates(holdings, localCurrency) : '';
  const missingRates = holdings.filter(
    holding => holding.currency && holding.exchangeRate == null,
  ).length;

  const { fetching: saving, setSecuritiesYearEndPrices } = useSetSecuritiesYearEndPrices();
  const save = useCallback(async () => {
    if (changes.length === 0 || invalid.length > 0) {
      return;
    }
    const saved = await setSecuritiesYearEndPrices({ year, prices: changes });
    if (saved) {
      setDrafts({});
      refetch({ requestPolicy: 'network-only' });
    }
  }, [changes, invalid, refetch, setSecuritiesYearEndPrices, year]);

  return (
    <PageLayout
      title={`Securities Year-End Prices ${year}`}
      description={`The price per unit of each Marketable security held on 31/12/${year}, which the ${year} securities fair value charge measures the holding at. With no price entered, it uses the bank's market price on or before 31/12, when there is a recent one, else the EODHD close of the last trading day on or before 31/12. Long-Term Investments stay at cost and are not listed.`}
      headerActions={
        <div className="flex flex-row flex-wrap items-end gap-4">
          <div className="space-y-1.5">
            <Label>Year</Label>
            <Select
              value={String(year)}
              onValueChange={value => {
                // Another year drops the typed prices, and a search-param change is not blocked
                void confirmDiscardUnsavedChanges().then(discard => {
                  if (discard) {
                    navigate(ROUTES.SECURITIES_YEAR_END_PRICES(Number(value)), { replace: true });
                  }
                });
              }}
            >
              <SelectTrigger className="w-28" aria-label="Year">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {selectableYearEndPricesYears().map(option => (
                  <SelectItem key={option} value={String(option)}>
                    {option}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button
            type="button"
            variant="outline"
            disabled={saving || Object.keys(drafts).length === 0}
            onClick={() => setDrafts({})}
          >
            Discard
          </Button>
          <Button
            type="button"
            disabled={saving || changes.length === 0 || invalid.length > 0}
            onClick={save}
          >
            <Save className="size-4" />
            Save {changes.length > 0 ? `${changes.length} ` : ''}
            {changes.length === 1 ? 'price' : 'prices'}
          </Button>
        </div>
      }
    >
      {error && (
        <Alert variant="destructive">
          <TriangleAlert className="size-4" />
          <AlertTitle>Could not load the year-end holdings</AlertTitle>
          <AlertDescription>{error.message}</AlertDescription>
        </Alert>
      )}
      {!report && fetching && <AccounterBarSpinner className="mx-auto w-40" />}
      {report && (
        <div className="flex flex-col gap-4">
          <Alert>
            <Info className="size-4" />
            <AlertDescription>
              {holdings.length === 0
                ? `No Marketable securities were held on 31/12/${year}.`
                : `${holdings.length} Marketable ${holdings.length === 1 ? 'security' : 'securities'} held on 31/12/${year}; ${missingCount === 0 ? 'every one has a price' : `${missingCount} without a price, entered, the bank's or EODHD's`}. Prices are in the currency each holding was bought in. After saving, regenerate the ${year} securities fair value charge to book them.`}
              {localCurrency && holdings.length > 0 && (
                <>
                  {' '}
                  {`Values in ${localCurrency} are at the rates of 31/12/${year} the charge converts at${rates ? `: ${rates}` : ''}.`}
                  {missingRates > 0 &&
                    ` ${missingRates} ${missingRates === 1 ? 'holding has' : 'holdings have'} no rate, so no ${localCurrency} value.`}
                </>
              )}
            </AlertDescription>
          </Alert>
          {holdings.length > 0 && (
            <div className="rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Security</TableHead>
                    <TableHead className="text-right">Units held</TableHead>
                    <TableHead className="text-right">Cost (FIFO)</TableHead>
                    <TableHead className="w-64">Price per unit on 31/12, and its source</TableHead>
                    <TableHead className="text-right">Fair value</TableHead>
                    <TableHead className="text-right">Unrealized gain / loss</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {holdings.map((holding, index) => (
                    <HoldingRow
                      key={holding.id}
                      holding={holding}
                      measured={measured[index]!}
                      localCurrency={localCurrency}
                      date={report.date}
                      edited={drafts[holding.id] !== undefined}
                      onDraftChange={text =>
                        setDrafts(current => ({ ...current, [holding.id]: text }))
                      }
                      disabled={saving}
                    />
                  ))}
                </TableBody>
                {localCurrency && (
                  <TableFooter>
                    <TableRow>
                      <TableCell colSpan={4}>
                        Total in {localCurrency}
                        {totals.unvalued > 0 && (
                          <span className="block text-xs font-normal text-muted-foreground">
                            {totals.unvalued} {totals.unvalued === 1 ? 'holding' : 'holdings'} with
                            no {localCurrency} value left out
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatMoney(totals.fairValueLocal, localCurrency)}
                      </TableCell>
                      <TableCell
                        className={`text-right tabular-nums ${totals.unrealizedLocal < 0 ? 'text-red-600' : 'text-green-700'}`}
                      >
                        {formatMoney(totals.unrealizedLocal, localCurrency)}
                      </TableCell>
                    </TableRow>
                  </TableFooter>
                )}
              </Table>
            </div>
          )}
        </div>
      )}
    </PageLayout>
  );
}

function HoldingRow({
  holding,
  measured,
  localCurrency,
  date,
  edited,
  onDraftChange,
  disabled,
}: {
  holding: Holding;
  measured: MeasuredHolding;
  localCurrency: Holding['currency'] | undefined;
  /** The date the prices are for */
  date: string;
  /** Whether a price was typed */
  edited: boolean;
  onDraftChange: (text: string) => void;
  disabled: boolean;
}): ReactElement {
  const {
    text,
    parsed,
    bankPrice,
    eodPrice,
    fallbackPrice,
    fairValue,
    unrealized,
    fairValueLocal,
    unrealizedLocal,
  } = measured;
  const { currency, units } = holding;
  const { name } = holding.security.business;
  // a holding in the local currency needs no second amount
  const showLocal = !!localCurrency && currency !== localCurrency;

  return (
    <TableRow>
      <TableCell>
        <div className="flex flex-col gap-1">
          <Link
            to={ROUTES.BUSINESSES.DETAIL_TAB(holding.security.business.id, 'security')}
            className="font-medium hover:underline"
          >
            {name}
          </Link>
          <span className="text-xs text-muted-foreground">
            {[holding.security.symbol, holding.security.isin].filter(Boolean).join(' · ')}
          </span>
          {holding.issue && (
            <span className="text-xs text-red-600">Cannot be measured: {holding.issue}</span>
          )}
        </div>
      </TableCell>
      <TableCell className="text-right tabular-nums">
        {units == null ? '—' : units.toLocaleString()}
      </TableCell>
      <TableCell className="text-right tabular-nums">{holding.cost?.formatted ?? '—'}</TableCell>
      <TableCell>
        {currency ? (
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2">
              <Input
                inputMode="decimal"
                aria-label={`Price of ${name} on 31/12`}
                aria-invalid={parsed === 'invalid'}
                value={text}
                placeholder={fallbackPrice == null ? 'No price' : String(fallbackPrice)}
                onChange={event => onDraftChange(event.target.value)}
                disabled={disabled}
                className="w-32 text-right tabular-nums"
              />
              <span className="text-sm text-muted-foreground">{currency}</span>
              {edited && <Badge variant="secondary">Edited</Badge>}
            </div>
            {typeof parsed === 'number' && !edited && holding.price && (
              <PriceSourceLine source="Entered" detail={`by hand, for ${date}`} />
            )}
            {parsed === null && (
              <FallbackPriceNote holding={holding} bankPrice={bankPrice} eodPrice={eodPrice} />
            )}
          </div>
        ) : (
          <span className="text-sm text-muted-foreground">Currency unknown</span>
        )}
      </TableCell>
      <TableCell className="text-right tabular-nums">
        {fairValue != null && currency ? formatMoney(fairValue, currency) : '—'}
        {showLocal && fairValueLocal != null && (
          <span className="block text-xs text-muted-foreground">
            {formatMoney(fairValueLocal, localCurrency)}
          </span>
        )}
      </TableCell>
      <TableCell
        className={`text-right tabular-nums ${unrealized == null ? '' : unrealized < 0 ? 'text-red-600' : 'text-green-700'}`}
      >
        {unrealized != null && currency ? formatMoney(unrealized, currency) : '—'}
        {showLocal && unrealizedLocal != null && (
          <span className="block text-xs">{formatMoney(unrealizedLocal, localCurrency)}</span>
        )}
      </TableCell>
    </TableRow>
  );
}

/** Where the price a row is measured at comes from, and the day it is of */
function PriceSourceLine({ source, detail }: { source: string; detail: string }): ReactElement {
  return (
    <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
      <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
        {source}
      </Badge>
      {detail}
    </span>
  );
}

/**
 * What the charge does for a holding with no price set: use the bank's price, else the market-data
 * provider's close, or why it can use neither. Next to a bank price, a provider close that is far
 * from it is pointed out.
 */
function FallbackPriceNote({
  holding,
  bankPrice,
  eodPrice,
}: {
  holding: Holding;
  bankPrice: number | null;
  eodPrice: number | null;
}): ReactElement | null {
  const whyNotBank = holding.bankPrice
    ? `the bank's price is in ${holding.bankPrice.currency}`
    : holding.bankPriceIssue;
  if (bankPrice != null) {
    const check = assessPriceSourcesDeviation(
      holding.priceSourcesDeviation,
      holding.eodPriceDate === holding.bankPriceDate,
    );
    return (
      <>
        <PriceSourceLine source="Bank" detail={`price of ${holding.bankPriceDate}`} />
        {check !== 'ok' && holding.eodPrice && holding.priceSourcesDeviation != null && (
          <span className="text-xs text-amber-700">
            EODHD {holding.eodPriceSymbol} closed at {holding.eodPrice.formatted} on{' '}
            {holding.eodPriceDate}, {formatShare(holding.priceSourcesDeviation)} away
            {check === 'mismatch'
              ? ': one of the two is wrong. Check the bank’s year-end statement and enter the price'
              : ': check it against the bank’s year-end statement'}
          </span>
        )}
      </>
    );
  }
  if (eodPrice != null) {
    return (
      <>
        <PriceSourceLine
          source="EODHD"
          detail={`${holding.eodPriceSymbol} close of ${holding.eodPriceDate}`}
        />
        {whyNotBank && (
          <span className="text-xs text-muted-foreground">No bank price to use: {whyNotBank}</span>
        )}
      </>
    );
  }
  if (!whyNotBank && !holding.eodPriceIssue) {
    return null;
  }
  return (
    <>
      {holding.bankPrice ? (
        <span className="text-xs text-amber-700">
          The bank&apos;s price is in {holding.bankPrice.currency}; enter a {holding.currency} price
        </span>
      ) : (
        holding.bankPriceIssue && (
          <span className="text-xs text-amber-700">
            No bank price to use: {holding.bankPriceIssue}
          </span>
        )
      )}
      {holding.eodPriceIssue && (
        <span className="text-xs text-amber-700">
          No EODHD close to use: {holding.eodPriceIssue}
        </span>
      )}
    </>
  );
}
