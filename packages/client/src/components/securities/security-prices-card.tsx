import { useState, type ReactElement } from 'react';
import { Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button.js';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card.js';
import { Input } from '@/components/ui/input.js';
import { Label } from '@/components/ui/label.js';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select.js';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table.js';
import { Currency } from '@/gql/graphql.js';
import type { TimelessDateString } from '@/helpers/dates.js';
import { useSecurityPrices } from '@/hooks/use-security-prices.js';
import { t } from '../../i18n/index.js';
import { formatSecurityDate } from './security-executions-table.js';

export type SecurityPriceRow = {
  id: string;
  date: TimelessDateString;
  price: { formatted: string; raw: number; currency: Currency };
};

interface Props {
  businessId: string;
  /** Marketable securities are measured at fair value; Long-Term Investments stay at cost */
  isTradable: boolean;
  /** The security's own currency, the default for a new price */
  currencyCode: Currency | null;
  prices: readonly SecurityPriceRow[];
  onChange: () => void;
}

/** The last year that has ended: the one a year-end price is usually entered for */
const lastClosedYear = (): number => new Date().getFullYear() - 1;

/**
 * Year-end market prices of a security, entered by hand from the bank's year-end statement. The
 * year-end securities fair value charge measures each Marketable holding at its 31/12 price.
 */
export function SecurityPricesCard({
  businessId,
  isTradable,
  currencyCode,
  prices,
  onChange,
}: Props): ReactElement {
  const { fetching, upsertSecurityPrice, deleteSecurityPrice } = useSecurityPrices();
  const [year, setYear] = useState(String(lastClosedYear()));
  const [price, setPrice] = useState('');
  const [currency, setCurrency] = useState<Currency>(currencyCode ?? Currency.Usd);

  const yearNumber = Number(year);
  const priceNumber = Number(price);
  const isValid =
    Number.isInteger(yearNumber) &&
    yearNumber >= 2000 &&
    yearNumber <= 2100 &&
    price.trim() !== '' &&
    Number.isFinite(priceNumber) &&
    priceNumber >= 0;

  const onSave = async () => {
    if (!isValid) {
      return;
    }
    const saved = await upsertSecurityPrice({
      businessId,
      date: `${yearNumber}-12-31` as TimelessDateString,
      price: priceNumber,
      currency,
    });
    if (saved) {
      setPrice('');
      onChange();
    }
  };

  const onDelete = async (date: TimelessDateString) => {
    const deleted = await deleteSecurityPrice({ businessId, date });
    if (deleted) {
      onChange();
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('Year-end prices')}</CardTitle>
        <CardDescription>
          {isTradable
            ? t(
                "The price per unit on 31/12, from the bank's year-end statement. The year-end securities fair value charge measures this Marketable holding at it, and reverses it on 1/1. With no price entered, it uses the bank's market price on or before 31/12.",
              )
            : t(
                'Long-Term Investments are kept at cost, so the year-end fair value charge does not measure this security. A price entered here is kept for reference.',
              )}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex flex-col gap-1">
            <Label htmlFor="security-price-year">{t('Year')}</Label>
            <Input
              id="security-price-year"
              type="number"
              className="w-28"
              value={year}
              onChange={event => setYear(event.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="security-price">{t('Price per unit on 31/12')}</Label>
            <Input
              id="security-price"
              type="number"
              step="any"
              min={0}
              className="w-40"
              value={price}
              onChange={event => setPrice(event.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="security-price-currency">{t('Currency')}</Label>
            <Select value={currency} onValueChange={value => setCurrency(value as Currency)}>
              <SelectTrigger id="security-price-currency" className="w-28">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.values(Currency).map(option => (
                  <SelectItem key={option} value={option}>
                    {option}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button onClick={onSave} disabled={!isValid || fetching}>
            {t('Save')}
          </Button>
        </div>

        {prices.length > 0 ? (
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('Date')}</TableHead>
                  <TableHead>{t('Price per unit')}</TableHead>
                  <TableHead className="w-12" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {prices.map(row => (
                  <TableRow key={row.id}>
                    <TableCell>{formatSecurityDate(row.date)}</TableCell>
                    <TableCell>
                      <bdi dir="ltr">{row.price.formatted}</bdi>
                    </TableCell>
                    <TableCell>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={t('Remove the price of {date}', { date: row.date })}
                        disabled={fetching}
                        onClick={() => onDelete(row.date)}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        ) : (
          <div className="text-sm text-gray-500">{t('No prices entered yet.')}</div>
        )}
      </CardContent>
    </Card>
  );
}
