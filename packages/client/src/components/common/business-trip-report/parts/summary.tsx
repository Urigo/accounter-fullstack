import type { ReactElement } from 'react';
import { BusinessTripReportSummaryFieldsFragmentDoc, Currency } from '../../../../gql/graphql.js';
import { getFragmentData, type FragmentType } from '../../../../gql/index.js';
import { currencyCodeToSymbol } from '../../../../helpers/currency.js';
import { t } from '../../../../i18n/index.js';
import { serverText } from '../../../../i18n/server-text.js';
import { Card } from '../../../ui/card.js';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../ui/table.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment BusinessTripReportSummaryFields on BusinessTrip {
    id
    ... on BusinessTrip @defer {
      summary {
        excessExpenditure {
          formatted
        }
        excessTax
        rows {
          type
          totalForeignCurrency {
            formatted
          }
          totalLocalCurrency {
            formatted
          }
          taxableForeignCurrency {
            formatted
          }
          taxableLocalCurrency {
            formatted
          }
          maxTaxableForeignCurrency {
            formatted
          }
          maxTaxableLocalCurrency {
            formatted
          }
          excessExpenditure {
            formatted
          }
        }
        errors
      }
    }
  }
`;

interface Props {
  data: FragmentType<typeof BusinessTripReportSummaryFieldsFragmentDoc>;
}

function normalizeSnakeCase(raw: string): string {
  return raw.split('_').map(upperFirst).join(' ');
}

function upperFirst(raw: string): string {
  return raw.slice(0, 1).toUpperCase() + raw.slice(1, raw.length).toLowerCase();
}

export const Summary = ({ data }: Props): ReactElement => {
  const { summary } = getFragmentData(BusinessTripReportSummaryFieldsFragmentDoc, data);

  if (!summary) {
    return <div>{t('Loading...')}</div>;
  }

  return (
    <div className="flex flex-col gap-2 mt-5">
      {/* Mantine's `Paper shadow="xs" p="md"` carried its own 16px padding; shadcn's Card
          carries none. `List withPadding` indented by theme.spacing.xl (32px). */}
      {summary.errors?.length && (
        <Card className="p-4 shadow-xs">
          <div className="text-red-500">{t('Errors:')}</div>
          <ul className="list-disc list-inside ps-8 text-sm">
            {summary.errors.map((error, i) => (
              <li key={i} className="text-red-500">
                {serverText(error)}
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Table className="border">
        <TableHeader>
          <TableRow>
            <TableHead>{t('Expense Type')}</TableHead>
            <TableHead>
              {t('Total {currency}', { currency: currencyCodeToSymbol(Currency.Usd) })}
            </TableHead>
            <TableHead>
              {t('Total {currency}', { currency: currencyCodeToSymbol(Currency.Ils) })}
            </TableHead>

            <TableHead>
              {t('Max Taxable {currency}', { currency: currencyCodeToSymbol(Currency.Usd) })}
            </TableHead>
            <TableHead>
              {t('Taxable {currency}', { currency: currencyCodeToSymbol(Currency.Usd) })}
            </TableHead>
            <TableHead>
              {t('Taxable {currency}', { currency: currencyCodeToSymbol(Currency.Ils) })}
            </TableHead>
            <TableHead>{t('Excess Expenditure')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {summary.rows.map(row => (
            <TableRow key={row.type}>
              <TableCell>{normalizeSnakeCase(row.type)}</TableCell>
              <TableCell>
                <bdi dir="ltr">{row.totalForeignCurrency?.formatted}</bdi>
              </TableCell>
              <TableCell>
                <bdi dir="ltr">{row.totalLocalCurrency?.formatted}</bdi>
              </TableCell>
              <TableCell>
                <bdi dir="ltr">{row.maxTaxableForeignCurrency?.formatted}</bdi>
              </TableCell>
              <TableCell>
                <bdi dir="ltr">{row.taxableForeignCurrency?.formatted}</bdi>
              </TableCell>
              <TableCell>
                <bdi dir="ltr">{row.taxableLocalCurrency?.formatted}</bdi>
              </TableCell>
              <TableCell>
                <bdi dir="ltr">{row.excessExpenditure?.formatted}</bdi>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {/* Mantine's `Grid`, on its own breakpoints (md 992, lg 1200) rather than Tailwind's,
          so the columns keep the widths they had. Its `justify="flex-end"` does not survive
          as `justify-end`: Mantine's Grid is flexbox, but `grid-cols-12` makes twelve `1fr`
          tracks that consume the full width, leaving `justify-content` no free space to
          distribute — the cells just auto-placed from column 1. Right alignment is explicit
          `col-start` positions instead: 6+10 of 12 at md (spans 4 and 3), 9+11 at lg (2 and 2). */}
      <div className="grid grid-cols-12 gap-4">
        <div className="col-span-12 col-start-1 min-[992px]:col-span-4 min-[992px]:col-start-6 min-[1200px]:col-span-2 min-[1200px]:col-start-9">
          {t('Excess Expenditure Tax:')}
          <div className="text-lg">{summary.excessTax ?? '0'}%</div>
        </div>
        <div className="col-span-12 col-start-1 flex flex-col justify-end min-[992px]:col-span-3 min-[992px]:col-start-10 min-[1200px]:col-span-2 min-[1200px]:col-start-11">
          <div className="text-lg">
            <bdi dir="ltr">{summary.excessExpenditure?.formatted ?? '0.00'}</bdi>
          </div>
        </div>
      </div>
    </div>
  );
};
