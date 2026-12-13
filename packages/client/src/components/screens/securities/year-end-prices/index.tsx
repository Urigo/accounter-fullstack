import { useCallback, useEffect, useMemo, useState, type ReactElement } from 'react';
import { Info, Save, TriangleAlert } from 'lucide-react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from 'urql';
import {
  SecuritiesYearEndPricesScreenDocument,
  type SecuritiesYearEndPricesScreenQuery,
} from '../../../../gql/graphql.js';
import { useSetSecuritiesYearEndPrices } from '../../../../hooks/use-set-securities-year-end-prices.js';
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
  TableHead,
  TableHeader,
  TableRow,
} from '../../../ui/table.js';
import {
  changedPrices,
  formatMoney,
  parsePriceDraft,
  resolveYearEndPricesYear,
  selectableYearEndPricesYears,
  type PriceRow,
} from './helpers.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query SecuritiesYearEndPricesScreen($year: Int!) {
    securitiesYearEndPrices(year: $year) {
      year
      date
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
  const missingCount = holdings.filter(
    holding => holding.currency && !holding.price && !usableBankPrice(holding),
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
      description={`The price per unit of each Marketable security held on 31/12/${year}, which the ${year} securities fair value charge measures the holding at. With no price entered, it uses the bank's market price on or before 31/12, when there is a recent one. Long-Term Investments stay at cost and are not listed.`}
      headerActions={
        <div className="flex flex-row flex-wrap items-end gap-4">
          <div className="space-y-1.5">
            <Label>Year</Label>
            <Select
              value={String(year)}
              onValueChange={value =>
                navigate(ROUTES.SECURITIES_YEAR_END_PRICES(Number(value)), { replace: true })
              }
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
                : `${holdings.length} Marketable ${holdings.length === 1 ? 'security' : 'securities'} held on 31/12/${year}; ${missingCount === 0 ? 'every one has a price' : `${missingCount} without a price, entered or the bank's`}. Prices are in the currency each holding was bought in. After saving, regenerate the ${year} securities fair value charge to book them.`}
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
                    <TableHead className="w-48">Price per unit on 31/12</TableHead>
                    <TableHead className="text-right">Fair value</TableHead>
                    <TableHead className="text-right">Unrealized gain / loss</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {holdings.map(holding => (
                    <HoldingRow
                      key={holding.id}
                      holding={holding}
                      draft={drafts[holding.id]}
                      onDraftChange={text =>
                        setDrafts(current => ({ ...current, [holding.id]: text }))
                      }
                      disabled={saving}
                    />
                  ))}
                </TableBody>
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
  draft,
  onDraftChange,
  disabled,
}: {
  holding: Holding;
  /** The typed price; undefined while the saved one is shown */
  draft: string | undefined;
  onDraftChange: (text: string) => void;
  disabled: boolean;
}): ReactElement {
  const text = draft ?? (holding.price ? String(holding.price.raw) : '');
  const parsed = parsePriceDraft(text);
  const { currency, units } = holding;
  const bankPrice = usableBankPrice(holding);
  // with no price typed, the charge falls back on the bank's
  const price = typeof parsed === 'number' ? parsed : parsed === null ? bankPrice : null;
  const fairValue = currency && units != null && price != null ? units * price : null;
  const unrealized = fairValue != null && holding.cost ? fairValue - holding.cost.raw : null;
  const { name } = holding.security.business;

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
                placeholder={bankPrice == null ? 'No price' : String(bankPrice)}
                onChange={event => onDraftChange(event.target.value)}
                disabled={disabled}
                className="w-32 text-right tabular-nums"
              />
              <span className="text-sm text-muted-foreground">{currency}</span>
              {draft !== undefined && <Badge variant="secondary">Edited</Badge>}
            </div>
            {parsed === null && <BankPriceNote holding={holding} bankPrice={bankPrice} />}
          </div>
        ) : (
          <span className="text-sm text-muted-foreground">Currency unknown</span>
        )}
      </TableCell>
      <TableCell className="text-right tabular-nums">
        {fairValue != null && currency ? formatMoney(fairValue, currency) : '—'}
      </TableCell>
      <TableCell
        className={`text-right tabular-nums ${unrealized == null ? '' : unrealized < 0 ? 'text-red-600' : 'text-green-700'}`}
      >
        {unrealized != null && currency ? formatMoney(unrealized, currency) : '—'}
      </TableCell>
    </TableRow>
  );
}

/** What the charge does for a holding with no price set: use the bank's price, or why it cannot */
function BankPriceNote({
  holding,
  bankPrice,
}: {
  holding: Holding;
  bankPrice: number | null;
}): ReactElement | null {
  if (bankPrice != null) {
    return (
      <span className="text-xs text-muted-foreground">
        Bank price of {holding.bankPriceDate} used
      </span>
    );
  }
  if (holding.bankPrice) {
    return (
      <span className="text-xs text-amber-700">
        The bank&apos;s price is in {holding.bankPrice.currency}; enter a {holding.currency} price
      </span>
    );
  }
  if (holding.bankPriceIssue) {
    return (
      <span className="text-xs text-amber-700">No bank price to use: {holding.bankPriceIssue}</span>
    );
  }
  return null;
}
