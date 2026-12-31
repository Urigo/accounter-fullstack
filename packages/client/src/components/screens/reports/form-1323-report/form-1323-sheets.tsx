import { useMemo, type ReactElement, type ReactNode } from 'react';
import { graphql, useFragment } from 'react-relay';
import { t } from '../../../../i18n/index.js';
import { cn } from '../../../../lib/utils.js';
import type { Form1323Sheets_report$key } from '../../../../relay/__generated__/Form1323Sheets_report.graphql.js';
import { FORM_BORDER, formatFormAmount, FormSheet } from '../tax-form-print-kit/index.js';
import { EditableCell } from '../typed-form/cell-editor.js';
import { Box, FormHeading, SignLine, Tick } from '../typed-form/form-parts.js';
import {
  AmountCell,
  CarriedAmountCell,
  CountryAmountCell,
  CountryNames,
  FormAmountsContext,
  printedCountries,
  useFormAmount,
  type FormAmount,
} from './amount-cells.js';
import {
  CAPITAL_GAIN_ROWS,
  firstCreditYear,
  INCOME_ROWS,
  LOSS_ROWS,
  notesOf,
  type IncomeRow,
} from './form-layout.js';

const reportFragment = graphql`
  fragment Form1323Sheets_report on Report1323 {
    year
    status
    companyName
    taxFileNumber
    taxRate
    otherIncomeDescription
    refundDeclared
    amounts {
      id
      field
      amount
      typed
      carried
      countries {
        country
        cellId
        amount
        typed
      }
    }
  }
`;

const incomeLabel = (field: string) => t('Income of field {field}', { field });
const taxLabel = (field: string) => t('Foreign tax of field {field}', { field });
const amountLabel = (field: string) => t('Amount of field {field}', { field });

/** The number the form prints beside a box, and the box */
function Numbered({
  number,
  className,
  children,
}: {
  number: string;
  className?: string;
  children: ReactNode;
}): ReactElement {
  return (
    <div className={cn('grid grid-cols-[2rem_1fr] font-semibold', FORM_BORDER, className)}>
      <span className="flex items-center justify-center border-e border-gray-900 font-bold">
        {number}
      </span>
      {children}
    </div>
  );
}

/** A part of the form in its frame */
function Part({
  testId,
  className,
  children,
}: {
  testId: string;
  className?: string;
  children: ReactNode;
}): ReactElement {
  return (
    <section
      data-testid={testId}
      className={cn('mt-2 flex break-inside-avoid flex-col gap-1 p-1.5', FORM_BORDER, className)}
    >
      {children}
    </section>
  );
}

/** A caption, the country, and the two boxes of an income and its foreign tax */
const ROW = 'grid grid-cols-[1fr_20mm_36mm_36mm] items-center gap-x-1.5';

const Note = ({ number }: { number: number }) => <sup className="text-[6.5pt]">({number})</sup>;

const Joins = ({ field, prefix = 'בשדה' }: { field: string; prefix?: string }) => (
  <>
    {prefix} <b>{field}</b> בטופס 1214
  </>
);

function CountryHeading(): ReactElement {
  return (
    <span className="text-center font-bold">
      מדינה
      <Note number={5} />
    </span>
  );
}

function IncomeLine({ row, taxRate }: { row: IncomeRow; taxRate: string }): ReactElement {
  return (
    <div className={ROW} data-testid={`row-${row.income}`}>
      <span>
        {row.caption} - בשיעור של {row.rate === 'CORPORATE' ? taxRate : row.rate}
        {row.note && <Note number={row.note} />}{' '}
        <span className="text-[7.5pt]">
          ({row.withTax ? 'הסכום, בתוספת המסים ששולמו בחו״ל, צורף' : 'הסכום צורף'} להכנסות{' '}
          <Joins field={row.joins} />)
        </span>
      </span>
      <CountryNames field={row.income} />
      <Numbered number={row.income}>
        <CountryAmountCell field={row.income} label={incomeLabel(row.income)} />
      </Numbered>
      <Numbered number={row.tax}>
        <CarriedAmountCell
          field={row.tax}
          label={taxLabel(row.tax)}
          carriedLabel={t('Unused credit of the five years before')}
        />
      </Numbered>
    </div>
  );
}

/** A caption with one numbered box, by country or not */
function SingleLine({
  caption,
  field,
  mark,
  byCountry = false,
  countryNames = false,
  children,
}: {
  caption: ReactNode;
  field: string;
  /** The circled number the form's formula refers to the box by */
  mark?: string;
  byCountry?: boolean;
  /** The form has a line for the country */
  countryNames?: boolean;
  /** More boxes of the line */
  children?: ReactNode;
}): ReactElement {
  return (
    <div
      className="grid grid-cols-[1fr_20mm_40mm_40mm] items-center gap-x-1.5"
      data-testid={`row-${field}`}
    >
      <span>{caption}</span>
      {countryNames ? <CountryNames field={field} /> : <span />}
      <div className="flex items-center gap-1">
        <Numbered number={field} className="grow">
          {byCountry ? (
            <CountryAmountCell field={field} label={amountLabel(field)} />
          ) : (
            <AmountCell field={field} label={amountLabel(field)} />
          )}
        </Numbered>
        <span className="w-3">{mark}</span>
      </div>
      {children}
    </div>
  );
}

function SignRow({ who }: { who: string }): ReactElement {
  return (
    <div className="mt-8 flex justify-between">
      <SignLine caption="תאריך" />
      <SignLine caption={who} />
      <SignLine caption="חתימה" />
    </div>
  );
}

/** The incomes that come from more than one country, which the form has no room for */
function CountryBreakdown({ amounts }: { amounts: readonly FormAmount[] }): ReactElement {
  const cell = cn('px-2 py-0.5', FORM_BORDER);
  return (
    <table className="mt-3 w-full border-collapse text-center">
      <thead>
        <tr>
          <th className={cell}>שדה</th>
          <th className={cell}>מדינה</th>
          <th className={cell}>סכום בש״ח</th>
        </tr>
      </thead>
      {amounts.map(amount => {
        const countries = printedCountries(amount);
        return (
          <tbody key={amount.field} className="break-inside-avoid">
            {countries.map(({ name, amount: ofCountry }, index) => (
              <tr key={name}>
                {index === 0 && (
                  <th className={cell} rowSpan={countries.length + 1}>
                    {amount.field}
                  </th>
                )}
                <td className={cell}>{name}</td>
                <td className={cell} dir="ltr">
                  {formatFormAmount(ofCountry)}
                </td>
              </tr>
            ))}
            <tr className="font-bold">
              <td className={cell}>סה״כ</td>
              <td className={cell} dir="ltr">
                {formatFormAmount(amount.amount ?? 0)}
              </td>
            </tr>
          </tbody>
        );
      })}
    </table>
  );
}

function RefundLine({ declared }: { declared: boolean | null }): ReactElement {
  const { amount } = useFormAmount('refundAmount');
  return (
    <div className="flex items-center gap-4">
      <EditableCell
        cellId="answer:refundDeclared"
        kind="BOOLEAN"
        label={t('A refund of foreign tax was received')}
        value={declared}
        typed={declared != null}
        optional
      >
        <span className="flex gap-8">
          <Tick checked={declared === false}>לא</Tick>
          <Tick checked={declared === true}>כן, בסך</Tick>
        </span>
      </EditableCell>
      <span
        className="inline-block w-36 border-b border-gray-900 font-semibold"
        data-has-amount={amount != null}
      >
        <AmountCell field="refundAmount" label={t('Amount of the refund')} />
      </span>
    </div>
  );
}

/**
 * Tax Authority form 1323 (נספח ד) of a company: its income from abroad and the foreign tax on it,
 * on two portrait A4 pages that follow the official form. Incomes from several countries are listed
 * on a third page, because the form has one line for the country of each.
 */
export function Form1323Sheets({
  report: reportKey,
}: {
  report: Form1323Sheets_report$key;
}): ReactElement {
  const report = useFragment(reportFragment, reportKey);
  const { year, amounts, otherIncomeDescription, refundDeclared } = report;
  const byField = useMemo(
    () => new Map<string, FormAmount>(amounts.map(amount => [amount.field, amount])),
    [amounts],
  );
  const severalCountries = amounts.filter(amount => printedCountries(amount).length > 1);
  const taxRate = report.taxRate == null ? '____' : `${report.taxRate}%`;
  const pages = severalCountries.length > 0 ? 3 : 2;

  const pageHead = (page: number) => (
    <header className="flex items-end justify-end gap-6 text-[9pt]">
      <span>
        מס׳ תיק{' '}
        <span className="inline-block min-w-36 border-b border-gray-900 text-center" dir="ltr">
          {report.taxFileNumber}
        </span>
      </span>
      <span>
        דף {page} מתוך {pages}
      </span>
      <b>1323</b>
    </header>
  );

  return (
    <FormAmountsContext.Provider value={byField}>
      <FormSheet testId="form-1323-1" className="text-[8.5pt] leading-tight print:px-px">
        <FormHeading
          formNumber={1323}
          year={year}
          title="נספח ד לטופס הדוח השנתי לחברה (טופס 1214)"
          subject="הכנסות מחו״ל ומס ששולם עליהן"
          draft={report.status === 'DRAFT'}
        />
        <p className="text-center">
          פירוט ההכנסות מחו״ל שנכללו בטופס 1214 והמס ששולם בשלהן בחו״ל. חובה לצרף נספח זה לדוח השנתי
          בו כלולות הכנסות חו״ל
          <Note number={1} />
        </p>
        <div className="mt-2 grid grid-cols-[1fr_50mm_25mm]">
          <Box caption="שם חבר בני אדם">
            <bdi>{report.companyName}</bdi>
          </Box>
          <Box caption="מספר תיק">
            <span dir="ltr">{report.taxFileNumber}</span>
          </Box>
          <Box caption="שנת המס">{year}</Box>
        </div>

        <Part testId="part-income">
          <div className={ROW}>
            <h3 className="font-bold">
              הכנסות חייבות
              <Note number={2} /> בשיעורי מס רגילים
            </h3>
            <CountryHeading />
            <span className="text-center font-bold">הכנסה חייבת</span>
            <span className="text-center text-[7.5pt] font-bold">
              מס ששולם מחוץ לישראל בגין הכנסה זו
              <Note number={3} />+<Note number={4} />
            </span>
          </div>
          {INCOME_ROWS.map(row => (
            <IncomeLine key={row.income} row={row} taxRate={taxRate} />
          ))}
          <div
            className="grid grid-cols-[auto_1fr_36mm_36mm] items-center gap-x-1.5"
            data-testid="row-other"
          >
            <span>הכנסה חייבת אחרת, פרט/י</span>
            <div className="border-b border-gray-900">
              <EditableCell
                cellId="text:otherIncomeDescription"
                kind="TEXT"
                label={t('What the other income is')}
                value={otherIncomeDescription}
                typed={otherIncomeDescription != null}
                optional
              >
                <bdi>{otherIncomeDescription}</bdi>
              </EditableCell>
            </div>
            <div className="border-b border-gray-900 font-semibold">
              <AmountCell field="otherIncome" label={t('Other income')} />
            </div>
            <div className="border-b border-gray-900 font-semibold">
              <CarriedAmountCell
                field="otherIncomeTax"
                label={t('Foreign tax on other income')}
                carriedLabel={t('Unused credit of the five years before')}
              />
            </div>
          </div>
        </Part>

        <Part testId="part-capital-gain">
          <div className={ROW}>
            <h3 className="font-bold">רווח הון</h3>
            <CountryHeading />
          </div>
          {CAPITAL_GAIN_ROWS.map(({ caption, income, tax }) => (
            <div key={income} className={ROW} data-testid={`row-${income}`}>
              <span>{caption}</span>
              <CountryNames field={income} />
              <Numbered number={income}>
                <CountryAmountCell field={income} label={incomeLabel(income)} />
              </Numbered>
              <Numbered number={tax}>
                <AmountCell field={tax} label={taxLabel(tax)} />
              </Numbered>
            </div>
          ))}
        </Part>

        <Part testId="part-controlled-company">
          <h3 className="font-bold">חברה נשלטת זרה (חנ״ז)</h3>
          <SingleLine
            field="443"
            byCountry
            countryNames
            caption={
              <>
                דיבידנד רעיוני שטרם חולק לבעל שליטה בחנ״ז (הסכום צורף{' '}
                <Joins field="155" prefix="לשדה" />)
              </>
            }
          />
          <SingleLine
            field="415"
            caption="יתרת רווחים של החנ״ז אשר חוייבו השנה ובשנים קודמות כדיבידנד רעיוני ואשר טרם חולקו בפועל"
          />
          <hr className="border-dashed border-gray-500" />
          <SingleLine field="416" byCountry mark="③" caption="דיבידנד מחנ״ז ששולם בפועל">
            <div className="flex items-center gap-1">
              <Numbered number="412" className="grow">
                <AmountCell field="412" label={taxLabel('412')} />
              </Numbered>
              <span className="w-3">①</span>
            </div>
          </SingleLine>
          <SingleLine
            field="417"
            byCountry
            mark="②"
            caption="דיבידנד רעיוני שחוייב בשנים קודמות הכלול בדיבידנד ששולם בפועל השנה (צמוד למדד)"
          />
          <SingleLine
            field="442"
            byCountry
            countryNames
            caption={
              <>
                דיבידנד נטו מחנ״ז ששולם בפועל (הסכום צורף <Joins field="155" prefix="לשדה" />)
              </>
            }
          />
          <SingleLine
            field="418"
            caption="המס ששולם בישראל בשנים קודמות בגין דיבידנד רעיוני מחנ״ז אשר חולק בפועל השנה (צמוד למדד), יש לצרף נייר עבודה"
          />
          <SingleLine
            field="419"
            caption={
              <>
                המס הזר ששולם השנה בגין חלק הדיבידנד בפועל אשר חוייב בעבר כדיבידנד רעיוני{' '}
                <span dir="ltr">(① × ② / ③)</span>
              </>
            }
          />
        </Part>
      </FormSheet>

      <FormSheet
        testId="form-1323-2"
        breakBefore
        className="text-[8.5pt] leading-tight print:px-px"
      >
        {pageHead(2)}
        <Part testId="part-vocational-company">
          <div className={ROW}>
            <h3 className="font-bold">חברת משלח יד זרה (חמי״ז)</h3>
            <CountryHeading />
          </div>
          <div className={ROW} data-testid="row-436">
            <span>
              דיבידנד רעיוני לבעל שליטה בחמי״ז - מס בשיעור {taxRate} (הסכום צורף{' '}
              <Joins field="155" prefix="לשדה" />)
            </span>
            <CountryNames field="436" />
            <Numbered number="436">
              <CountryAmountCell field="436" label={incomeLabel('436')} />
            </Numbered>
            <Numbered number="435">
              <AmountCell field="435" label={taxLabel('435')} />
            </Numbered>
          </div>
          <SingleLine field="437" byCountry countryNames caption="דיבידנד מחמי״ז ששולם בפועל" />
          <SingleLine field="440" caption="מס ששולם בישראל בגין דיבידנד רעיוני עבור דיבידנד זה" />
          <SingleLine
            field="445"
            byCountry
            caption="דיבידנד נטו מחמי״ז ששולם בפועל לפי סעיף 75ב1(ו)(2)"
          />
          <SingleLine field="446" caption="מס ששולם מחוץ לישראל בגין דיבידנד מחמי״ז ששולם בפועל" />
        </Part>

        <Part testId="part-total-income">
          <div className="grid grid-cols-[1fr_50mm] items-center">
            <span>
              <b>סה״כ הכנסות חייבות מחו״ל</b> סיכום ההכנסות למעט רווח הון (יועבר לשדה <b>290</b>{' '}
              בטופס 1214)
            </span>
            <div className="border-b border-gray-900 font-bold">
              <AmountCell field="totalIncome" label={t('Total income from abroad')} />
            </div>
          </div>
        </Part>

        <Part testId="part-losses">
          <h3 className="font-bold">יתרות הפסדים להעברה לשנה הבאה</h3>
          {LOSS_ROWS.map(({ caption, field }) => (
            <div key={field} className="grid grid-cols-[1fr_50mm] items-center">
              <span>{caption}</span>
              <Numbered number={field}>
                {field === '425' ? (
                  <CarriedAmountCell
                    field={field}
                    label={amountLabel(field)}
                    carriedLabel={t('Capital losses from abroad of earlier years')}
                  />
                ) : (
                  <AmountCell field={field} label={amountLabel(field)} />
                )}
              </Numbered>
            </div>
          ))}
          <div className="grid grid-cols-[1fr_50mm] items-center">
            <span>
              סה״כ הפסד מחו״ל (יועבר <Joins field="299" prefix="לשדה" />)
            </span>
            <div className="border-b border-gray-900 font-bold">
              <AmountCell field="totalLoss" label={t('Total loss from abroad')} />
            </div>
          </div>
        </Part>

        <Part testId="part-turnover">
          <div className="grid grid-cols-[1fr_50mm] items-center">
            <span>מחזור עיסקי מחו״ל</span>
            <Numbered number="494">
              <AmountCell field="494" label={amountLabel('494')} />
            </Numbered>
          </div>
          <hr className="border-gray-900" />
          <h3 className="font-bold">פטור השתתפות לחברת החזקות ישראלית</h3>
          <div className="grid grid-cols-[1fr_50mm] items-end">
            <span>
              הכנסות פטורות מרווח הון במכירת מניה מזכה, מדיבידנד שהתקבל בשל מניה מזכה, מריבית וה״ה
              ממוסד כספי בחו״ל (סעיף 67 ה)
            </span>
            <div className="border-b border-gray-900 font-semibold">
              <AmountCell
                field="participationExemption"
                label={t('Income exempt by the participation exemption')}
              />
            </div>
          </div>
        </Part>

        <Part testId="part-declaration" className="gap-2 border-2 px-6 py-3 text-[9pt]">
          <h3 className="text-center font-bold underline">הצהרת מנהלי החברה</h3>
          <p>
            החברה קיבלה החזר בגין מסים ששולמו לרשויות המס של מדינה זרה ו/או חברת בת/נכדה קיבלו החזרי
            מס בגין מסים ששולמו לרשויות המס של מדינה זרה ושנתבעו כזיכוי בחישוב המס של החברה בישראל
            בגין שנות המס הקודמות
          </p>
          <RefundLine declared={refundDeclared ?? null} />
          <p>
            אני מתחייב/ת להודיע לפקיד השומה על כל שינוי או החזר בגין המס ששולם מחוץ לישראל על ידי
            החברה ושדווח בדו״ח זה.
          </p>
          <p>סכום המס המדווח שולם מחוץ לישראל החל משנת המס {firstCreditYear(year)} ואילך.</p>
          <SignRow who="שם המנהל/ת" />
          <SignRow who="שם המסייע/ת" />
        </Part>

        <ol className="mt-4 border-t border-dashed border-gray-900 pt-2 text-[7.5pt]">
          {notesOf(year).map((note, index) => (
            <li key={index}>
              ({index + 1}) {note}
            </li>
          ))}
        </ol>
      </FormSheet>

      {severalCountries.length > 0 && (
        <FormSheet
          testId="form-1323-3"
          breakBefore
          className="text-[9pt] leading-tight print:px-px"
        >
          {pageHead(3)}
          <h2 className="mt-4 text-center text-[11pt] font-bold">
            פירוט לפי מדינה של הסכומים בטופס 1323 לשנת המס {year}
          </h2>
          <CountryBreakdown amounts={severalCountries} />
        </FormSheet>
      )}
    </FormAmountsContext.Provider>
  );
}
