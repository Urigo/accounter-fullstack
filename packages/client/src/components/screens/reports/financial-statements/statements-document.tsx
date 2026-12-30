import { useEffect, type ReactElement, type ReactNode } from 'react';
import { Printer } from 'lucide-react';
import { graphql, useFragment } from 'react-relay';
import { textDirection } from '../../../../helpers/text-direction.js';
import { t } from '../../../../i18n/index.js';
import type { StatementsDocument_statements$key } from '../../../../relay/__generated__/StatementsDocument_statements.graphql.js';
import { Button } from '../../../ui/button.js';
import { Blank, FormSheet, ReloadingFade } from '../tax-form-print-kit/index.js';
import { DOCUMENT_CAPTIONS } from './document-captions.js';
import {
  asOfYearEnd,
  cssString,
  hebrewLongDate,
  keepAbbreviationStops,
  runningHeaderText,
} from './document-format.js';
import { StatementTable } from './statement-table.js';
import { StatementsNotes } from './statements-notes.js';

const documentFragment = graphql`
  fragment StatementsDocument_statements on FinancialStatements {
    year
    status
    hasComparatives
    company {
      name
      registrationNumber
    }
    titles {
      document
      balanceSheet
      profitAndLoss
      notes
      contents
      note
      currency
    }
    contents {
      key
      title
    }
    balanceSheet {
      rows {
        ...StatementTable_rows
      }
    }
    profitAndLoss {
      rows {
        ...StatementTable_rows
      }
    }
    retainedEarnings {
      title
      dividendInBrackets
      rows {
        ...StatementTable_rows
      }
    }
    notes {
      key
    }
    auditorReport {
      title
      paragraphs
      signerName
      signerTitle
      date
      signatureLine
    }
    approval {
      date
      signatories {
        name
        title
      }
    }
    footnotes {
      marker
      text
    }
    integralNotesLine
    ...StatementsNotes_statements
  }
`;

/**
 * The custom property the printed pages read the company's name from, for their running header
 * (`@page statements` in `index.css`). A page's margin takes its values from the root element.
 */
export const COMPANY_PROPERTY = '--statements-company';

/**
 * The custom property the printed pages read the draft mark from: every page but the cover has it
 * in its top corner while the statements are not final, so a page a long note continues on is not
 * taken for a final one. The mark in each section's header stays as well: it is what the screen
 * shows, and what a browser that draws no page margin boxes prints.
 */
export const DRAFT_PROPERTY = '--statements-draft';

/** The face (Times New Roman) and the text size of the whole document, on screen as in print */
const DOCUMENT_STYLE = 'font-statements text-sm leading-relaxed';

type SectionProps = {
  testId: string;
  /** Every section but the cover starts a new printed page */
  first?: boolean;
  company: string;
  draft: boolean;
  title?: string;
  subtitle?: string;
  children: ReactNode;
};

/**
 * A section of the document on a page of its own: the company's name and the section's title on
 * top, and the draft mark in the corner while the statements are not final.
 */
function DocumentSection({
  testId,
  first = false,
  company,
  draft,
  title,
  subtitle,
  children,
}: SectionProps): ReactElement {
  return (
    <FormSheet testId={testId} breakBefore={!first} className={DOCUMENT_STYLE}>
      {title !== undefined && (
        <header className="relative mb-6 text-center">
          {draft && (
            <span
              // A pixel under the top: at the very top of a section that starts a printed page,
              // the browser draws the mark's upper border at the foot of the page before
              className="absolute end-0 top-px border border-gray-900 px-2 text-xs font-bold tracking-widest"
              data-testid="draft-mark"
            >
              {DOCUMENT_CAPTIONS.draft}
            </span>
          )}
          <p className="text-base font-bold" data-testid="section-company">
            <bdi dir={textDirection(company, 'rtl')}>{company}</bdi>
          </p>
          <h3 className="text-base font-bold underline underline-offset-4">
            <bdi dir={textDirection(title, 'rtl')}>{title}</bdi>
          </h3>
          {subtitle !== undefined && <p className="font-bold">{subtitle}</p>}
        </header>
      )}
      {children}
    </FormSheet>
  );
}

/**
 * The line under a statement that says the notes are part of the statements, small, as filed
 * statements print it. The server words it; with none, nothing prints.
 */
function IntegralNotesLine({ line }: { line: string | null | undefined }): ReactElement | null {
  if (!line) {
    return null;
  }
  return (
    <p dir="rtl" className="mt-6 break-before-avoid text-xs" data-testid="integral-notes-line">
      <bdi dir={textDirection(line, 'rtl')}>{line}</bdi>
    </p>
  );
}

type Props = {
  data: StatementsDocument_statements$key;
  /** The document is being read again: it is dimmed, and cannot be printed meanwhile */
  fetching: boolean;
  /**
   * The last read failed and this is an earlier one, which may no longer be what the server would
   * print: it is dimmed and cannot be printed. The screen says why around it.
   */
  stale?: boolean;
  /** The screen's own controls of the document, before the print button; never printed */
  toolbar?: ReactNode;
  /** What the screen says about the copy shown, above the document; never printed */
  notice?: ReactNode;
};

/**
 * The financial statements of a year as they print: the cover, the contents, the auditor's report
 * when there is one, the balance sheet with who approved it, the profit and loss with the retained
 * earnings movement, and the notes. Hebrew and right to left whatever the interface language is.
 * Each section is a sheet of the print kit, so the page prints as the document alone, on A4, a
 * section per page. Every printed page but the cover has the company's name on top and its number
 * at the bottom (`@page statements` in `index.css`).
 */
export function StatementsDocument({
  data,
  fetching,
  stale = false,
  toolbar,
  notice,
}: Props): ReactElement {
  const statements = useFragment(documentFragment, data);
  const {
    year,
    hasComparatives,
    company,
    titles,
    contents,
    balanceSheet,
    profitAndLoss,
    retainedEarnings,
    notes,
    auditorReport,
    approval,
    footnotes,
    integralNotesLine,
  } = statements;
  const draft = statements.status === 'DRAFT';
  const table = { year, hasComparatives, noteCaption: titles.note, currency: titles.currency };
  const section = { company: company.name, draft };
  // The running header of the printed pages: the company's name, handed to the page rule
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty(COMPANY_PROPERTY, cssString(runningHeaderText(company.name)));
    return () => {
      root.style.removeProperty(COMPANY_PROPERTY);
    };
  }, [company.name]);
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty(DRAFT_PROPERTY, cssString(draft ? DOCUMENT_CAPTIONS.draft : ''));
    return () => {
      root.style.removeProperty(DRAFT_PROPERTY);
    };
  }, [draft]);
  const approvalDate = hebrewLongDate(approval.date);
  const reportDate = hebrewLongDate(auditorReport?.date);

  return (
    <div
      className="financial-statements-document flex flex-col gap-4 print:block"
      data-testid="statements-document"
    >
      <div className="flex flex-wrap items-center justify-end gap-3 print:hidden">
        {toolbar}
        <Button
          type="button"
          disabled={fetching || stale}
          data-testid="print"
          onClick={() => window.print()}
        >
          <Printer className="size-4" />
          {t('Print / Save PDF')}
        </Button>
      </div>
      <p className="text-end text-xs text-gray-500 print:hidden" data-testid="print-hint">
        {t(
          'The company name on top of each page, the page numbers and the draft mark on every page print from Chrome and Edge; other browsers may leave them out.',
        )}
      </p>
      {notice != null && <div className="flex flex-col gap-2 print:hidden">{notice}</div>}

      <ReloadingFade fetching={fetching || stale}>
        <DocumentSection testId="section-cover" first {...section}>
          <div className="flex min-h-[120mm] flex-col items-center justify-center gap-4 text-center">
            <h2 className="text-3xl font-bold" data-testid="cover-company">
              <bdi dir={textDirection(company.name, 'rtl')}>{company.name}</bdi>
            </h2>
            {company.registrationNumber && (
              <p dir="rtl" data-testid="registration-number">
                {DOCUMENT_CAPTIONS.registrationNumber} <bdi>{company.registrationNumber}</bdi>
              </p>
            )}
            <p className="mt-8 text-2xl font-bold" data-testid="cover-title">
              <bdi dir={textDirection(titles.document, 'rtl')}>{titles.document}</bdi>
            </p>
            <p className="text-lg">{asOfYearEnd(year)}</p>
            {draft && (
              <p
                className="mt-8 border-2 border-gray-900 px-6 py-1 text-xl font-bold tracking-[0.4em]"
                data-testid="draft-mark"
              >
                {DOCUMENT_CAPTIONS.draft}
              </p>
            )}
          </div>
        </DocumentSection>

        <DocumentSection testId="section-contents" title={titles.contents} {...section}>
          <ol className="mx-auto flex max-w-[120mm] list-inside list-decimal flex-col gap-2">
            {contents.map(entry => (
              <li key={entry.key} data-contents-key={entry.key}>
                <bdi dir={textDirection(entry.title, 'rtl')}>{entry.title}</bdi>
              </li>
            ))}
          </ol>
        </DocumentSection>

        {auditorReport && (
          <DocumentSection testId="section-auditorReport" title={auditorReport.title} {...section}>
            <div className="flex flex-col gap-3">
              {auditorReport.paragraphs.map((paragraph, index) => (
                <p
                  key={index}
                  dir={textDirection(paragraph, 'rtl')}
                  className="whitespace-pre-line text-justify"
                >
                  {keepAbbreviationStops(paragraph)}
                </p>
              ))}
            </div>
            <div className="mt-10 break-inside-avoid" data-testid="auditor-signature">
              {auditorReport.signatureLine && (
                // The same line the signatories of the statements sign on
                <div className="mt-12 w-48" data-testid="auditor-signature-line">
                  <Blank className="w-full" />
                </div>
              )}
              <p className="font-bold">
                <bdi dir={textDirection(auditorReport.signerName, 'rtl')}>
                  {auditorReport.signerName}
                </bdi>
              </p>
              <p>
                <bdi dir={textDirection(auditorReport.signerTitle, 'rtl')}>
                  {auditorReport.signerTitle}
                </bdi>
              </p>
              {reportDate && (
                <p className="mt-2">
                  {DOCUMENT_CAPTIONS.date}: {reportDate}
                </p>
              )}
            </div>
          </DocumentSection>
        )}

        <DocumentSection
          testId="section-balanceSheet"
          title={titles.balanceSheet}
          subtitle={asOfYearEnd(year)}
          {...section}
        >
          <StatementTable
            testId="balance-sheet"
            rows={balanceSheet.rows}
            layout="balanceSheet"
            footnotes={footnotes}
            {...table}
          />
          <IntegralNotesLine line={integralNotesLine} />
          <div className="mt-10 break-inside-avoid" data-testid="approval">
            <p>
              {DOCUMENT_CAPTIONS.approvalDate}:{' '}
              {approvalDate ? (
                <span data-testid="approved-on">{approvalDate}</span>
              ) : (
                <Blank className="w-40" />
              )}
            </p>
            {approval.signatories.length > 0 && (
              <div className="mt-12 flex flex-wrap justify-around gap-8">
                {approval.signatories.map((signatory, index) => (
                  <div key={index} className="w-48 text-center" data-testid="signatory">
                    <Blank className="w-full" />
                    <p className="font-bold">
                      <bdi dir={textDirection(signatory.name, 'rtl')}>{signatory.name}</bdi>
                    </p>
                    <p>
                      <bdi dir={textDirection(signatory.title, 'rtl')}>{signatory.title}</bdi>
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </DocumentSection>

        <DocumentSection testId="section-profitAndLoss" title={titles.profitAndLoss} {...section}>
          <StatementTable
            testId="profit-and-loss"
            rows={profitAndLoss.rows}
            layout="profitAndLoss"
            footnotes={footnotes}
            {...table}
          />
          {retainedEarnings && (
            // The server writes the dividend as it prints, in brackets or plain: nothing is added
            <div
              className="mt-10 break-inside-avoid"
              data-dividend-in-brackets={retainedEarnings.dividendInBrackets}
            >
              <h3 className="mb-3 text-center font-bold underline underline-offset-4">
                <bdi dir={textDirection(retainedEarnings.title, 'rtl')}>
                  {retainedEarnings.title}
                </bdi>
              </h3>
              <StatementTable
                testId="retained-earnings"
                rows={retainedEarnings.rows}
                layout="plain"
                footnotes={footnotes}
                {...table}
              />
            </div>
          )}
          <IntegralNotesLine line={integralNotesLine} />
        </DocumentSection>

        {notes.length > 0 && (
          <DocumentSection
            testId="section-notes"
            title={titles.notes}
            subtitle={asOfYearEnd(year)}
            {...section}
          >
            <StatementsNotes data={statements} />
          </DocumentSection>
        )}
      </ReloadingFade>
    </div>
  );
}
