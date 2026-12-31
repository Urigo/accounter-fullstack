import type { ReactElement, ReactNode } from 'react';
import { graphql, useFragment } from 'react-relay';
import { t } from '../../../../i18n/index.js';
import { cn } from '../../../../lib/utils.js';
import type { Form1322Sheet_form$key } from '../../../../relay/__generated__/Form1322Sheet_form.graphql.js';
import type { Form1322Sheet_report$key } from '../../../../relay/__generated__/Form1322Sheet_report.graphql.js';
import { FORM_BORDER, formatFormAmount, FormSheet } from '../tax-form-print-kit/index.js';
import { EditableCell } from '../typed-form/cell-editor.js';
import type { CellKind } from '../typed-form/cell-text.js';
import { Box, FormHeading, SignLine, Tick, YesNo } from '../typed-form/form-parts.js';
import { bankName } from './helpers.js';

const reportFragment = graphql`
  fragment Form1322Sheet_report on Report1322 {
    year
    status
    companyName
    taxFileNumber
  }
`;

const formFragment = graphql`
  fragment Form1322Sheet_form on Report1322Form {
    key
    foreignAsset
    period
    transactionSymbol
    soldToRelatedParty
    boughtFromRelatedParty
    reit
    withholdingAccounts {
      bankNumber
      branchNumber
      accountNumber
    }
    forms867Count
    gain
    currentLossOffset
    carriedLossOffset
    otherCapitalLossOffset
    businessLossOffset
    taxableIncome
    salesTotal
    lossesCarriedForward
    overridden
  }
`;

/** Column headings of part ג, and the field numbers printed beside its lines 1 to 5 */
const RATE_COLUMNS = [
  { rate: '15%', fields: ['12', '32', '62', '89', '82'] },
  { rate: '20%', fields: ['10', '30', '60', '93', '99'] },
  // the company column: every company's gains go here, at the corporate tax rate
  { rate: '25%', company: true, fields: ['13', '33', '63', '85', '87'] },
  { rate: '30%', fields: ['48', '49', '51', '54', '65'] },
  { rate: '35%', fields: ['44', '36', '34', '84', '86'] },
];

const INCOME_LINES = [
  '1. רווח חייב במס, לפני קיזוז הפסדים',
  '2. קיזוז הפסדי הון שוטפים מניירות ערך',
  '3. קיזוז הפסדי הון מועברים מניירות ערך',
  '4. קיזוז הפסדי הון שאינם מניירות ערך',
  '5. קיזוז הפסדים שוטפים מעסק',
];

const HELPER_LINES = [
  '1. הכנסה מריבית ודיבידנד מניירות ערך',
  '2. קיזוז הפסד הון שוטף מניירות ערך הניתן לקיזוז כנגד הכנסה מריבית ודיבידנד',
  '3. קיזוז הפסד הון מניירות ערך שנוצר עד ליום 31.12.05 כנגד הכנסה מריבית ודיבידנד ששיעור המס החל עליהם אינו עולה על 20%',
  'העברה לשדות 055/141/157/067/060 בטופס 1301',
];

const cell = cn('px-1 align-middle', FORM_BORDER);

function PartTitle({ children }: { children: ReactNode }): ReactElement {
  return <h3 className="mt-2 mb-0.5 text-[9pt] font-bold">{children}</h3>;
}

/**
 * Tax Authority form 1322 (נספח ג) of one kind of sales, on one portrait A4 page. Its layout
 * follows the official form; what a company does not fill (the columns of an individual's rates,
 * the helper table of interest and dividends) is printed empty. `number` counts the forms 1322 of
 * the year.
 */
export function Form1322Sheet({
  report: reportKey,
  form: formKey,
  number,
  breakBefore,
}: {
  report: Form1322Sheet_report$key;
  form: Form1322Sheet_form$key;
  number: number;
  breakBefore: boolean;
}): ReactElement {
  const report = useFragment(reportFragment, reportKey);
  const form = useFragment(formFragment, formKey);
  const { year } = report;

  const editable = (
    field: string,
    kind: CellKind,
    label: string,
    value: number | boolean | null | undefined,
    children: ReactNode,
  ) => (
    <EditableCell
      cellId={`form:${form.key}:${field}`}
      kind={kind}
      label={label}
      value={value}
      typed={form.overridden.includes(field)}
    >
      {children}
    </EditableCell>
  );
  const amount = (field: string, label: string, value: number) =>
    editable(field, 'AMOUNT', label, value, <span dir="ltr">{formatFormAmount(value)}</span>);
  const yesNo = (field: string, label: string, value: boolean) =>
    editable(field, 'BOOLEAN', label, value, <YesNo value={value} />);

  const incomeCells = [
    amount('13', t('Taxable gain before losses (field 13)'), form.gain),
    amount('33', t('Offset of the year’s securities losses (field 33)'), form.currentLossOffset),
    amount(
      '63',
      t('Offset of securities losses brought forward (field 63)'),
      form.carriedLossOffset,
    ),
    amount('85', t('Offset of other capital losses (field 85)'), form.otherCapitalLossOffset),
    amount('87', t('Offset of the year’s business losses (field 87)'), form.businessLossOffset),
  ];
  // two accounts to a line, and the form's two lines even when fewer are needed
  const accountLines = Array.from(
    { length: Math.max(2, Math.ceil(form.withholdingAccounts.length / 2)) },
    (_, line) => [form.withholdingAccounts[line * 2], form.withholdingAccounts[line * 2 + 1]],
  );

  return (
    <FormSheet
      testId={`form-1322-${form.key}`}
      breakBefore={breakBefore}
      className="text-[9pt] leading-tight print:px-px"
    >
      <FormHeading
        formNumber={1322}
        year={year}
        title="נספח ג לטופס הדוח השנתי"
        draft={report.status === 'DRAFT'}
      />
      <div className="text-center text-[8pt]">
        <p>
          על חבר בני אדם או יחיד שני״ע רשומים בספרי העסק לצרף בנוסף לטופס זה את נספח ג(1) (טופס
          1325)
        </p>
        <p>
          הטופס אינו מיועד לניירות ערך שחלות עליהם הוראות המעבר לביטולו של סעיף 6 לחוק התיאומים בשל
          אינפלציה אשר ידווחו ע״ג נספח ג2 (טופס 1326)
        </p>
      </div>

      <PartTitle>א. פרטי המכירות</PartTitle>
      <div className="grid grid-cols-12" data-testid="part-sales">
        <Box caption="שם המוכר (הנישום)" className="col-span-5">
          <bdi>{report.companyName}</bdi>
        </Box>
        <Box caption="מספר תיק" className="col-span-4">
          <span dir="ltr">{report.taxFileNumber}</span>
        </Box>
        <Box caption="מכירה לצד קשור" className="col-span-3">
          {yesNo('soldToRelatedParty', t('Sale to a related party'), form.soldToRelatedParty)}
        </Box>
        <Box caption="נייר ערך" className="col-span-7">
          <span className="flex flex-wrap justify-center gap-x-2">
            <Tick checked>בבעלותי</Tick>
            <Tick checked={false}>בבעלות בן/בת זוגי</Tick>
            <span className="font-normal">שנה לפני הנישואין/בירושה</span>
            <Tick checked={false}>כן</Tick>
            <Tick checked={false}>לא</Tick>
          </span>
        </Box>
        <Box caption="נכס בחו״ל" className="col-span-2">
          <YesNo value={form.foreignAsset} />
        </Box>
        <Box caption="רכישה מצד קשור" className="col-span-3">
          {yesNo(
            'boughtFromRelatedParty',
            t('Purchase from a related party'),
            form.boughtFromRelatedParty,
          )}
        </Box>
        <Box caption="רווח מקרן השקעות במקרקעין" className="col-span-3">
          {yesNo('reit', t('Gain from a real estate investment fund'), form.reit)}
        </Box>
        <div className={cn('col-span-9 grid grid-cols-[2fr_3fr] gap-x-2 p-1', FORM_BORDER)}>
          <Tick checked={form.period === 'WITHHELD'}>
            נוכה מס במקור על רווחים
            <br />
            מני״ע המדווחים בטופס זה
          </Tick>
          <div className="flex flex-col">
            <Tick checked={form.period !== 'WITHHELD'}>לא נוכה מס במקור:</Tick>
            <span className="ps-4">
              <Tick checked={form.period === 'H1'}>
                הרווחים ממכירות בתקופה שבין ינואר ליוני {year}
              </Tick>
            </span>
            <span className="ps-4">
              <Tick checked={form.period === 'H2'}>
                הרווחים ממכירות בתקופה שבין יולי לדצמבר {year}
              </Tick>
            </span>
          </div>
        </div>
      </div>

      <PartTitle>
        <span className="flex items-center gap-1">
          ב. פרטי החשבונות מהם נוכה מס במקור
          <span className="flex items-center gap-1 font-normal">
            מצורפים בזאת
            <span className="inline-block min-w-12 border-b border-gray-900">
              {editable(
                'forms867Count',
                'COUNT',
                t('Number of forms 867 attached'),
                form.forms867Count,
                form.forms867Count,
              )}
            </span>
            טופסי 867 א + ב
          </span>
        </span>
      </PartTitle>
      <table className="w-full table-fixed border-collapse text-center" data-testid="part-accounts">
        <thead>
          <tr>
            {[0, 1].flatMap(side =>
              ['שם המנכה', 'מספר הסניף', 'מספר חשבון'].map(caption => (
                <th key={`${side}-${caption}`} className={cn(cell, 'font-normal')}>
                  {caption}
                </th>
              )),
            )}
          </tr>
        </thead>
        <tbody>
          {accountLines.map((accounts, line) => (
            <tr key={line} className="h-[8mm]">
              {accounts.flatMap((account, side) => [
                <td key={`${side}-bank`} className={cell}>
                  {account && bankName(account.bankNumber)}
                </td>,
                <td key={`${side}-branch`} className={cell}>
                  {account?.branchNumber}
                </td>,
                <td key={`${side}-account`} className={cell}>
                  {account?.accountNumber}
                </td>,
              ])}
            </tr>
          ))}
        </tbody>
      </table>

      <PartTitle>ג. הכנסה מניירות ערך</PartTitle>
      <table className="w-full table-fixed border-collapse text-center" data-testid="part-income">
        <colgroup>
          <col className="w-[25%]" />
          {RATE_COLUMNS.flatMap(({ rate, company }) => [
            <col key={`${rate}-field`} className="w-[4%]" />,
            <col key={rate} className={company ? 'w-[17%]' : 'w-[9.5%]'} />,
          ])}
        </colgroup>
        <thead>
          <tr>
            <th className={cell} />
            {RATE_COLUMNS.flatMap(({ rate, company }) => [
              <th key={`${rate}-field`} className={cn(cell, 'px-0 text-[7pt] font-normal')}>
                קוד
              </th>,
              <th key={rate} className={cell}>
                <div>הכנסה בשיעור</div>
                <div>{rate}</div>
                {company && <div className="font-normal">חב״א**-מס חברות</div>}
              </th>,
            ])}
          </tr>
        </thead>
        <tbody>
          {INCOME_LINES.map((caption, line) => (
            <tr key={caption} className="h-[10mm]">
              <th className={cn(cell, 'text-start font-normal')}>{caption}</th>
              {RATE_COLUMNS.flatMap(({ rate, company, fields }) => [
                <td key={`${rate}-field`} className={cn(cell, 'px-0 font-bold')}>
                  {fields[line]}
                </td>,
                <td key={rate} className={cn(cell, 'font-semibold')}>
                  {company && incomeCells[line]}
                </td>,
              ])}
            </tr>
          ))}
          <tr className="h-[10mm]">
            <th className={cn(cell, 'text-start font-normal')}>
              6. הכנסה חייבת <span className="whitespace-nowrap">(חישוב 1-2-3-4-5)</span>
            </th>
            {RATE_COLUMNS.flatMap(({ rate, company }) => [
              <td key={`${rate}-field`} className={cell} />,
              <td key={rate} className={cn(cell, 'font-bold')} data-testid={`income-${rate}`}>
                {company && <span dir="ltr">{formatFormAmount(form.taxableIncome)}</span>}
              </td>,
            ])}
          </tr>
        </tbody>
      </table>
      <div className={cn('mt-1 grid w-1/2 grid-cols-[1fr_2rem_1fr] bg-gray-100', FORM_BORDER)}>
        <span className="p-1">סכום המכירות</span>
        <span className="border-x border-gray-900 p-1 text-center font-bold">56</span>
        <span className="font-semibold">
          {amount('56', t('Sales total (field 56)'), form.salesTotal)}
        </span>
      </div>

      <p className="mt-2 mb-0.5 text-[9pt]">
        טבלת עזר לקיזוז יתרת הפסד מניירות ערך כנגד הכנסות מריבית ודיבידנד מניירות ערך
      </p>
      <table className="w-full table-fixed border-collapse text-center" data-testid="part-helper">
        <thead>
          <tr>
            <th className={cn(cell, 'w-[45%]')} />
            {['15%', '20%', '25%', '30%'].map(rate => (
              <th key={rate} className={cell}>
                בשיעור {rate}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {HELPER_LINES.map(caption => (
            <tr key={caption} className="h-[8.5mm]">
              <th className={cn(cell, 'text-start font-normal')}>{caption}</th>
              <td className={cell} />
              <td className={cell} />
              <td className={cell} />
              <td className={cell} />
            </tr>
          ))}
        </tbody>
      </table>
      <div className={cn('mt-1 grid w-1/2 grid-cols-2 bg-gray-100', FORM_BORDER)}>
        <span className="p-1">הפסדים להעברה מניירות ערך</span>
        <span className="border-s border-gray-900 font-semibold">
          {amount(
            'lossesCarriedForward',
            t('Securities losses to carry forward'),
            form.lossesCarriedForward,
          )}
        </span>
      </div>

      <div className="mt-8 flex justify-between">
        <SignLine caption="תאריך" />
        <SignLine caption="שם" />
        <SignLine caption="חתימה" />
      </div>

      <div
        className={cn('mt-2 flex items-stretch gap-1 bg-gray-100 p-1', FORM_BORDER)}
        data-testid="part-transmitter"
      >
        <span className="flex w-14 items-center text-center font-bold">לשימוש המשדר</span>
        {[
          ['שייכות (1 - חברה)', 1],
          ['סמל עסקה', form.transactionSymbol],
          ['1 - נכס בחו״ל', form.foreignAsset ? 1 : null],
          ['מספר נספח', number],
          ['סעיף שומה', null],
          ['שנת מס', year],
          ['מספר תיק', report.taxFileNumber],
        ].map(([caption, value]) => (
          <Box key={caption} caption={caption} className="grow bg-white">
            <span dir="ltr">{value}</span>
          </Box>
        ))}
      </div>
      <p className="mt-1 text-[7.5pt]">** חב״א = חבר בני אדם</p>
    </FormSheet>
  );
}
