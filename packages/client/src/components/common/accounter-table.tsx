import { useState, type MouseEvent, type ReactElement, type ReactNode } from 'react';
import { t } from '../../i18n/index.js';
import { cn } from '../../lib/utils.js';
import { isRowToggleClick } from '../charges/row-toggle-click.js';
import { Button } from '../ui/button.js';
import { Card } from '../ui/card.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table.js';
import { ExpandRowButton } from './expand-row-button.js';

export interface AccounterTableProps<T, U> {
  striped?: boolean;
  stickyHeader?: boolean;
  columns: Array<{
    title: string | ReactNode;
    disabled?: boolean;
    value: (item: T, context?: U) => string | ReactNode;
    style?: React.CSSProperties;
  }>;
  items: Array<T>;
  moreInfo?: (item: T) => ReactNode;
  showButton?: boolean;
  rowContext?: (item: T) => U | undefined;
}

export interface AccountTableRow<T, U> {
  item: T;
  columns: AccounterTableProps<T, U>['columns'];
  moreInfo?: AccounterTableProps<T, U>['moreInfo'];
  stateBaseId?: string;
  isShowAll: boolean;
  rowContext?: (item: T) => U | undefined;
}

export function AccounterTableRow<T, U>(props: AccountTableRow<T, U>): ReactElement {
  const [opened, setOpened] = useState(props.isShowAll);
  const [lastShowAll, setLastShowAll] = useState(props.isShowAll);
  // "Show all" opens or closes every row; each can still be toggled on its own afterwards.
  if (lastShowAll !== props.isShowAll) {
    setLastShowAll(props.isShowAll);
    setOpened(props.isShowAll);
  }
  const moreInfoValue = props.moreInfo ? props.moreInfo(props.item) : null;
  const canExpand = moreInfoValue !== null;
  const toggle = (): void => setOpened(prev => !prev);

  return (
    <>
      <TableRow
        className={cn(canExpand && 'cursor-pointer')}
        onClick={
          canExpand
            ? (event: MouseEvent<HTMLTableRowElement>): void => {
                if (isRowToggleClick(event)) {
                  toggle();
                }
              }
            : undefined
        }
      >
        {/* First, so opening a row never takes a horizontal scroll, however wide the table is. */}
        {props.moreInfo && (
          <TableCell>
            {canExpand ? (
              <ExpandRowButton isExpanded={opened} onToggle={toggle} />
            ) : (
              <p>{t('No Data Related')}</p>
            )}
          </TableCell>
        )}
        {props.columns.map((c, index) =>
          c.disabled ? null : (
            <TableCell key={String(index)} style={c.style}>
              {c.value(props.item, props.rowContext ? props.rowContext(props.item) : undefined)}
            </TableCell>
          ),
        )}
      </TableRow>
      {opened && canExpand && (
        <TableRow>
          <TableCell colSpan={12}>
            <Card className="w-full shadow-lg">{moreInfoValue}</Card>
          </TableCell>
        </TableRow>
      )}
    </>
  );
}

/** The header of the expand buttons' column, for a table that renders `AccounterTableRow` itself */
export function MoreInfoTableHead(): ReactElement {
  return (
    <TableHead className="w-0">
      <span className="sr-only">{t('More Info')}</span>
    </TableHead>
  );
}

export function AccounterTable<T, U>(props: AccounterTableProps<T, U>): ReactNode {
  const [isShowAll, setIsShowAll] = useState(false);

  return (
    <>
      <div className="flex flex-row justify-end w-full">
        {props.showButton === true ? (
          <Button
            type="button"
            onClick={(): void => {
              setIsShowAll(prev => !prev);
            }}
          >
            {isShowAll ? t('Hide All') : t('Show All')}
          </Button>
        ) : null}
      </div>
      {/* `highlightOnHover` is gone from the props: TableRow highlights on hover
          unconditionally, so a prop that could only ever turn it off — and which no caller
          passed as false — would have been API that did nothing. Mantine's striped selector
          was `> tbody > tr:nth-of-type(odd)`; the child combinators matter because these
          tables nest a table in their expanded row. */}
      <Table className={cn(props.striped && '[&>tbody>tr:nth-child(odd)]:bg-gray-50')}>
        <TableHeader className={cn(props.stickyHeader && 'sticky top-0 z-20')}>
          <TableRow className="px-10 py-10 title-font tracking-wider font-medium text-gray-900 text-sm bg-gray-100 rounded-ss rounded-es">
            {props.moreInfo && <MoreInfoTableHead />}
            {props.columns.map((c, index) =>
              c.disabled ? null : <TableHead key={String(index)}>{c.title}</TableHead>,
            )}
          </TableRow>
        </TableHeader>
        <TableBody>
          {props.items.map((item, index) => (
            <AccounterTableRow
              key={index}
              columns={props.columns}
              item={item}
              moreInfo={props.moreInfo}
              isShowAll={isShowAll}
              rowContext={props.rowContext}
            />
          ))}
        </TableBody>
      </Table>
    </>
  );
}
