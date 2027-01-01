import { useState, type ReactElement, type ReactNode } from 'react';
import { t } from '../../../i18n/index.js';
import type { ReportCommentaryRow_commentary$key } from '../../../relay/__generated__/ReportCommentaryRow_commentary.graphql.js';
import { ToggleExpansionButton } from '../../common/index.js';
import { TableCell, TableHead, TableRow } from '../../ui/table.js';
import { ReportCommentaryRow } from '../shared/report-commentary-row.js';
import {
  componentRows,
  type RowText,
  type TaxReportComponent,
  type TaxReportLine,
  type TaxReportYear,
} from './row-explanations.js';

type Props = {
  label: string;
  /** A remark that always shows under the label */
  note?: ReactNode;
  /** What the row says of itself when it is opened */
  text: RowText;
  /** The reported year, then the years it is compared with */
  years: readonly TaxReportYear[];
  value: (year: TaxReportYear) => string;
  /** The line whose components the server gives */
  line?: TaxReportLine;
  /** The ledger records the row is made of, by sort code, in the reported year */
  commentary?: ReportCommentaryRow_commentary$key;
  isTotal?: boolean;
  testId?: string;
};

/** A row of the tax report. Opened, it says what it means, how it is computed and from what. */
export const TaxReportRow = ({ commentary, ...props }: Props): ReactElement =>
  commentary ? (
    <ReportCommentaryRow
      dataRow={button => <FigureRow {...props} button={button} />}
      commentaryData={commentary}
      explanation={<Explanation text={props.text} />}
    />
  ) : (
    <ComputedRow {...props} />
  );

const ComputedRow = (props: Omit<Props, 'commentary'>): ReactElement => {
  const { line, text, years, label, value } = props;
  const [opened, setOpened] = useState(false);
  const rows = opened && line ? componentRows(line, years) : [];

  return (
    <>
      <FigureRow
        {...props}
        button={<ToggleExpansionButton toggleExpansion={setOpened} isExpanded={opened} />}
      />
      {opened && (
        <>
          <TableRow className="bg-muted/40">
            <TableCell colSpan={99}>
              <Explanation text={text} />
              {line && rows.length === 0 && (
                <p className="mt-1 text-sm text-muted-foreground">
                  {t('Every part of this row is zero in the years shown.')}
                </p>
              )}
            </TableCell>
          </TableRow>
          {rows.map(row => (
            <TableRow
              key={row.key}
              className="bg-muted/40 text-sm"
              data-testid="tax-report-component"
            >
              <TableCell className="ps-8 whitespace-normal">{row.label}</TableCell>
              <ComponentCells byYear={row.byYear} />
            </TableRow>
          ))}
          {rows.length > 0 && (
            <TableRow className="border-b-2 bg-muted/40 text-sm font-medium">
              <TableCell className="ps-8 whitespace-normal">
                {t('Total: {name}', { name: label })}
              </TableCell>
              <YearCells
                cells={years.map(year => (
                  <bdi key={year.year} dir="ltr">
                    {value(year)}
                  </bdi>
                ))}
              />
            </TableRow>
          )}
        </>
      )}
    </>
  );
};

const FigureRow = ({
  label,
  note,
  years,
  value,
  isTotal,
  testId,
  button,
}: Props & { button: ReactElement | null }): ReactElement => {
  const Cell = isTotal ? TableHead : TableCell;
  const [reported, ...reference] = years;
  return (
    <TableRow data-testid={testId}>
      <Cell className="whitespace-normal">
        {label}
        {note}
      </Cell>
      <Cell>{reported && <bdi dir="ltr">{value(reported)}</bdi>}</Cell>
      <TableHead>{button}</TableHead>
      {reference.map(year => (
        <Cell key={year.year}>
          <bdi dir="ltr">{value(year)}</bdi>
        </Cell>
      ))}
    </TableRow>
  );
};

const Explanation = ({ text }: { text: RowText }): ReactElement => (
  <div className="max-w-3xl text-sm whitespace-normal" data-testid="tax-report-explanation">
    <p>{text.meaning}</p>
    <p className="mt-1 text-muted-foreground">
      <span className="font-medium">{t('How it is computed:')}</span> {text.formula}
    </p>
  </div>
);

/** The cells of the years, in the columns of the report: the second one holds the row's button */
const YearCells = ({ cells: [reported, ...reference] }: { cells: ReactNode[] }): ReactElement => (
  <>
    <TableCell>{reported}</TableCell>
    <TableCell />
    {reference.map((cell, index) => (
      <TableCell key={index}>{cell}</TableCell>
    ))}
  </>
);

const ComponentCells = ({
  byYear,
}: {
  byYear: readonly (TaxReportComponent | undefined)[];
}): ReactElement => (
  <YearCells
    cells={byYear.map((component, index) =>
      component ? (
        <div key={index}>
          <bdi dir="ltr">{component.amount.formatted}</bdi>
          {component.base && component.rate != null && (
            <div className="text-xs text-muted-foreground">
              <bdi dir="ltr">
                {component.base.formatted} × {(component.rate * 100).toFixed(1)}%
              </bdi>
            </div>
          )}
        </div>
      ) : (
        '–'
      ),
    )}
  />
);
