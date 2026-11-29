import type { ReactElement } from 'react';
import { Link } from 'react-router-dom';
import {
  DepreciationReportDisposalsFragmentDoc,
  type DepreciationDisposalType,
} from '../../../../gql/graphql.js';
import { getFragmentData, type FragmentType } from '../../../../gql/index.js';
import { formatTimelessDate } from '../../../../helpers/dates.js';
import { formatStringifyAmount } from '../../../../helpers/numbers.js';
import { ROUTES } from '../../../../router/routes.js';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../ui/table.js';
import { useReportLabels, type LabelKey, type ReportLang } from './i18n.js';
import { Ltr } from './ltr.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment DepreciationReportDisposals on DepreciationReportRecord {
    id
    chargeId
    description
    disposals {
      id
      type
      disposalDate
      description
      charge {
        id
      }
      disposedCost {
        raw
      }
      accumulatedDepreciation {
        raw
      }
      netBookValue {
        raw
      }
      proceeds {
        raw
      }
      gainLoss {
        raw
      }
    }
  }
`;

export const DISPOSAL_TYPE_LABEL_KEYS: Record<DepreciationDisposalType, LabelKey> = {
  SALE: 'disposalTypeSale',
  COST_REFUND: 'disposalTypeCostRefund',
  WRITE_OFF: 'disposalTypeWriteOff',
};

const amount = (value: number) => (
  <Ltr>{value < 0 ? `(${formatStringifyAmount(-value, 0)})` : formatStringifyAmount(value, 0)}</Ltr>
);

type Props = {
  records: FragmentType<typeof DepreciationReportDisposalsFragmentDoc>[];
  lang: ReportLang;
};

/** The report year's sales and write-offs: the working paper behind the disposals columns (1342 / 1399ח) */
export const DepreciationDisposalsTable = ({ records, lang }: Props): ReactElement | null => {
  const t = useReportLabels(lang);
  const rows = records
    .map(record => getFragmentData(DepreciationReportDisposalsFragmentDoc, record))
    .flatMap(record => record.disposals.map(disposal => ({ record, disposal })))
    .sort((a, b) => a.disposal.disposalDate.localeCompare(b.disposal.disposalDate));

  if (rows.length === 0) {
    return null;
  }

  const total = (pick: (row: (typeof rows)[number]) => number) =>
    rows.reduce((sum, row) => sum + pick(row), 0);

  return (
    <div className="mt-8" {...(lang === 'he' ? { dir: 'rtl', lang: 'he' } : {})}>
      <h3 className="text-lg font-bold mb-2">{t('disposalsTitle')}</h3>
      <Table>
        <TableHeader>
          <TableRow className="border-b border-black">
            <TableHead className="text-start">{t('asset')}</TableHead>
            <TableHead className="text-start">{t('disposalDate')}</TableHead>
            <TableHead className="text-start">{t('disposalType')}</TableHead>
            <TableHead className="text-start">{t('disposedCost')}</TableHead>
            <TableHead className="text-start">{t('accumulatedDepreciation')}</TableHead>
            <TableHead className="text-start">{t('netBookValue')}</TableHead>
            <TableHead className="text-start">{t('proceeds')}</TableHead>
            <TableHead className="text-start">{t('gainLoss')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map(({ record, disposal }) => (
            <TableRow key={disposal.id}>
              <TableCell>
                <Link className="underline" to={ROUTES.CHARGES.DETAIL(record.chargeId)}>
                  {record.description ?? t('asset')}
                </Link>
                {disposal.description && (
                  <span className="block text-xs text-muted-foreground">
                    {disposal.description}
                  </span>
                )}
              </TableCell>
              <TableCell>
                <Ltr>{formatTimelessDate(disposal.disposalDate, 'dd/MM/yyyy')}</Ltr>
              </TableCell>
              <TableCell>
                {disposal.charge ? (
                  <Link className="underline" to={ROUTES.CHARGES.DETAIL(disposal.charge.id)}>
                    {t(DISPOSAL_TYPE_LABEL_KEYS[disposal.type])}
                  </Link>
                ) : (
                  t(DISPOSAL_TYPE_LABEL_KEYS[disposal.type])
                )}
              </TableCell>
              <TableCell>{amount(disposal.disposedCost.raw)}</TableCell>
              <TableCell>{amount(disposal.accumulatedDepreciation.raw)}</TableCell>
              <TableCell>{amount(disposal.netBookValue.raw)}</TableCell>
              <TableCell>{amount(disposal.proceeds.raw)}</TableCell>
              <TableCell>{amount(disposal.gainLoss.raw)}</TableCell>
            </TableRow>
          ))}
          <TableRow className="font-bold border-b border-black">
            <TableCell colSpan={3}>{t('total')}</TableCell>
            <TableCell>{amount(total(row => row.disposal.disposedCost.raw))}</TableCell>
            <TableCell>{amount(total(row => row.disposal.accumulatedDepreciation.raw))}</TableCell>
            <TableCell>{amount(total(row => row.disposal.netBookValue.raw))}</TableCell>
            <TableCell>{amount(total(row => row.disposal.proceeds.raw))}</TableCell>
            <TableCell>{amount(total(row => row.disposal.gainLoss.raw))}</TableCell>
          </TableRow>
        </TableBody>
      </Table>
    </div>
  );
};
