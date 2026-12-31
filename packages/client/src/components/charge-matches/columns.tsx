import type { ColumnDef } from '@tanstack/react-table';
import type { ChargeType, TimelessDateString } from '@/helpers/index.js';
import type { TableFeaturesConfig } from '@/lib/table-features.js';
import { t } from '../../i18n/index.js';
import { DataTableColumnHeader, Score } from '../common/index.js';
import { Checkbox } from '../ui/checkbox.js';
import { Business } from './cells/business.js';
import { DateCell } from './cells/date.js';
import { Tags } from './cells/tags.js';
import { TaxCategory } from './cells/tax-category.js';
import { TypeCell } from './cells/type.js';
import type { ChargeMatchRow } from './index.js';
import { MatchReasons } from './match-reasons.js';

export const columns: ColumnDef<TableFeaturesConfig, ChargeMatchRow>[] = [
  {
    id: 'select',
    cell: ({ row }) => (
      <Checkbox
        checked={row.original.isSelected}
        onCheckedChange={value => {
          row.original.selectCharge(value ? row.original.id : null);
          return value;
        }}
        aria-label={t('Select charge')}
      />
    ),
    enableSorting: false,
    enableHiding: false,
  },
  {
    accessorKey: 'confidenceScore',
    header: ({ column }) => <DataTableColumnHeader column={column} title={t('Score')} />,
    cell: ({ row }) => {
      const confidenceScore = row.getValue<number>('confidenceScore');
      return <Score value={confidenceScore * 100} size="sm" />;
    },
  },
  {
    id: 'reasons',
    header: () => t('In common'),
    cell: ({ row }) => <MatchReasons reasons={row.original.reasons} className="max-w-64" />,
    enableSorting: false,
  },
  {
    accessorKey: 'type',
    header: ({ column }) => <DataTableColumnHeader column={column} title={t('Type')} />,
    cell: ({ row }) => <TypeCell type={row.getValue<ChargeType>('type')} />,
  },
  {
    accessorKey: 'date',
    header: ({ column }) => <DataTableColumnHeader column={column} title={t('Date')} />,
    cell: ({ row }) => <DateCell date={row.getValue<TimelessDateString | undefined>('date')} />,
  },
  {
    accessorKey: 'amountRaw',
    header: ({ column }) => <DataTableColumnHeader column={column} title={t('Amount')} />,
    cell: ({ row }) => {
      const amount = row.original.amountFormatted;
      return (
        <p className="text-sm font-medium">
          <bdi dir="ltr">{amount}</bdi>
        </p>
      );
    },
  },
  {
    accessorKey: 'vatAmountRaw',
    header: ({ column }) => <DataTableColumnHeader column={column} title={t('VAT')} />,
    cell: ({ row }) => {
      const vatAmount = row.original.vatAmountFormatted;
      return (
        <p className="text-sm font-medium">
          <bdi dir="ltr">{vatAmount}</bdi>
        </p>
      );
    },
  },
  {
    id: 'businessName',
    accessorFn: row => row.business?.name,
    header: ({ column }) => <DataTableColumnHeader column={column} title={t('Main Business')} />,
    cell: ({ row }) => <Business business={row.original.business} />,
  },
  {
    accessorKey: 'description',
    header: ({ column }) => <DataTableColumnHeader column={column} title={t('Description')} />,
    cell: ({ row }) => {
      const description = row.getValue<string>('description');
      return <p className="text-sm font-medium max-w-100 whitespace-normal">{description}</p>;
    },
  },
  {
    accessorKey: 'tags',
    header: ({ column }) => <DataTableColumnHeader column={column} title={t('Tags')} />,
    cell: ({ row }) => <Tags tags={row.getValue('tags')} />,
    enableSorting: false,
  },
  {
    accessorKey: 'taxCategoryName',
    header: ({ column }) => <DataTableColumnHeader column={column} title={t('Tax Category')} />,
    cell: ({ row }) => (
      <TaxCategory
        taxCategory={{
          id: row.original.taxCategoryId,
          name: row.original.taxCategoryName,
        }}
      />
    ),
  },
];
