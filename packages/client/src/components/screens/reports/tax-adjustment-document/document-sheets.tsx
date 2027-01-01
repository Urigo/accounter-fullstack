import type { ReactElement, ReactNode } from 'react';
import { Printer } from 'lucide-react';
import { graphql, useFragment } from 'react-relay';
import { textDirection } from '../../../../helpers/text-direction.js';
import { t } from '../../../../i18n/index.js';
import { cn } from '../../../../lib/utils.js';
import type { DocumentSheets_document$key } from '../../../../relay/__generated__/DocumentSheets_document.graphql.js';
import { Button } from '../../../ui/button.js';
import { DOCUMENT_CAPTIONS } from '../financial-statements/document-captions.js';
import { hebrewLongDate, keepAbbreviationStops } from '../financial-statements/document-format.js';
import { Blank, FormSheet, ReloadingFade } from '../tax-form-print-kit/index.js';

const sheetsFragment = graphql`
  fragment DocumentSheets_document on TaxAdjustmentDocument {
    year
    status
    company {
      name
      registrationNumber
    }
    letter {
      title
      addressee
      paragraphs
      signerName
      signerTitle
      date
    }
    table {
      title
      subtitle
      currency
      rows {
        key
        kind
        label
        figure {
          text
        }
      }
    }
    signature {
      date
      signatories {
        name
        title
      }
    }
  }
`;

/**
 * The fixed Hebrew words of the printed document that the server's document does not carry. The
 * document is Hebrew whatever the interface language is, so none of these goes through `t()`.
 */
const CAPTIONS = {
  date: DOCUMENT_CAPTIONS.date,
  regards: 'בכבוד רב,',
  name: 'שם',
  role: 'תפקיד',
  signature: 'חתימה',
} as const;

/** The serif face and the text size of the document, on screen as in print */
const DOCUMENT_STYLE = 'font-serif text-sm leading-relaxed';

type RowLook = { row: string; label: string; figure: string };

/**
 * How a row of the table looks by its kind: the profit and the taxable income are bold, the
 * taxable income over a double rule, as is each kind of income that is a bottom line of its own; a
 * group's total has one rule over its figure; the rows of a group, the parts of the split and a loss
 * carried forward are set in from their caption.
 */
function rowLook(kind: string): RowLook {
  switch (kind) {
    case 'OPENING':
      return { row: 'font-bold', label: '', figure: '' };
    case 'HEADING':
      return { row: 'font-bold', label: 'pt-4 underline underline-offset-4', figure: '' };
    case 'ITEM':
    case 'SPLIT':
    case 'CARRIED':
      return { row: '', label: 'ps-6', figure: '' };
    case 'SUBTOTAL':
      return { row: '', label: 'ps-6', figure: 'border-t border-gray-900' };
    case 'BASKET':
    case 'TOTAL':
      return {
        row: 'font-bold',
        label: 'pt-4',
        figure: 'border-t border-b-4 border-double border-gray-900',
      };
    default:
      return { row: '', label: '', figure: '' };
  }
}

function DraftMark(): ReactElement {
  return (
    <span
      className="absolute end-0 top-px border border-gray-900 px-2 text-xs font-bold tracking-widest"
      data-testid="draft-mark"
    >
      {DOCUMENT_CAPTIONS.draft}
    </span>
  );
}

type Props = {
  data: DocumentSheets_document$key;
  /** The document is being read again: it is dimmed, and cannot be printed meanwhile */
  fetching: boolean;
  /** The last read failed and this is an earlier one: it is dimmed and cannot be printed */
  stale?: boolean;
  /** The screen's own controls of the document, before the print button; never printed */
  toolbar?: ReactNode;
  /** What the screen says about the copy shown, above the document; never printed */
  notice?: ReactNode;
};

/**
 * The tax adjustment report as it prints, in the layout of the report that is filed: the
 * accountant's covering letter on the first page, and on the second the table alone (no notes, no
 * buttons) with the line the company signs on. Hebrew and right to left whatever the interface
 * language is. Each page is a sheet of the print kit, as the financial statements are, so the
 * browser prints the document alone, on A4. The amounts arrive printed from the server.
 */
export function DocumentSheets({
  data,
  fetching,
  stale = false,
  toolbar,
  notice,
}: Props): ReactElement {
  const { status, company, letter, table, signature } = useFragment(sheetsFragment, data);
  const draft = status === 'DRAFT';
  const letterDate = hebrewLongDate(letter.date);
  const signatureDate = hebrewLongDate(signature.date);

  return (
    <div className="flex flex-col gap-4 print:block" data-testid="tax-adjustment-document">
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
      {notice != null && <div className="flex flex-col gap-2 print:hidden">{notice}</div>}

      <ReloadingFade fetching={fetching || stale}>
        <FormSheet testId="page-letter" className={DOCUMENT_STYLE}>
          <div className="relative flex min-h-[200mm] flex-col">
            {draft && <DraftMark />}
            <p data-testid="letter-date">
              {CAPTIONS.date}: {letterDate ?? <Blank className="w-40" />}
            </p>
            {letter.addressee.length > 0 && (
              <div className="mt-8" data-testid="letter-addressee">
                {letter.addressee.map((line, index) => (
                  <p key={index}>
                    <bdi dir={textDirection(line, 'rtl')}>{keepAbbreviationStops(line)}</bdi>
                  </p>
                ))}
              </div>
            )}
            <h2
              className="mt-10 mb-6 text-center text-base font-bold underline underline-offset-4"
              data-testid="letter-title"
            >
              <bdi dir={textDirection(letter.title, 'rtl')}>
                {keepAbbreviationStops(letter.title)}
              </bdi>
            </h2>
            <div className="flex flex-col gap-4" data-testid="letter-body">
              {letter.paragraphs.map((paragraph, index) => (
                <p
                  key={index}
                  dir={textDirection(paragraph, 'rtl')}
                  className="whitespace-pre-line text-justify"
                >
                  {keepAbbreviationStops(paragraph)}
                </p>
              ))}
            </div>
            <div className="mt-16 w-64 break-inside-avoid self-end" data-testid="letter-signature">
              <p>{CAPTIONS.regards}</p>
              <div className="mt-12">
                <Blank className="w-full" />
              </div>
              {letter.signerName ? (
                <p className="font-bold" data-testid="letter-signer">
                  <bdi dir={textDirection(letter.signerName, 'rtl')}>
                    {keepAbbreviationStops(letter.signerName)}
                  </bdi>
                </p>
              ) : null}
              {letter.signerTitle ? (
                <p data-testid="letter-signer-title">
                  <bdi dir={textDirection(letter.signerTitle, 'rtl')}>{letter.signerTitle}</bdi>
                </p>
              ) : null}
            </div>
          </div>
        </FormSheet>

        <FormSheet testId="page-table" breakBefore className={DOCUMENT_STYLE}>
          <header className="relative mb-8 text-center">
            {draft && <DraftMark />}
            <p className="text-base font-bold" data-testid="table-company">
              <bdi dir={textDirection(company.name, 'rtl')}>
                {keepAbbreviationStops(company.name)}
              </bdi>
            </p>
            {company.registrationNumber && (
              <p data-testid="table-registration-number">
                {DOCUMENT_CAPTIONS.registrationNumber} <bdi>{company.registrationNumber}</bdi>
              </p>
            )}
            <h2
              className="mt-2 text-base font-bold underline underline-offset-4"
              data-testid="table-title"
            >
              {table.title}
            </h2>
            <p className="font-bold" data-testid="table-subtitle">
              {table.subtitle}
            </p>
          </header>

          <table className="mx-auto w-full max-w-[150mm] border-collapse" data-testid="table">
            <thead>
              <tr>
                <th />
                <th className="w-36 pb-2 text-center font-bold underline underline-offset-4">
                  {table.currency}
                </th>
              </tr>
            </thead>
            <tbody>
              {table.rows.map(row => {
                const look = rowLook(row.kind);
                return (
                  <tr
                    key={row.key}
                    className={cn('break-inside-avoid', look.row)}
                    data-line-key={row.key}
                    data-kind={row.kind}
                  >
                    <td className={cn('py-1 align-bottom', look.label)}>
                      <bdi dir={textDirection(row.label, 'rtl')}>
                        {keepAbbreviationStops(row.label)}
                      </bdi>
                    </td>
                    <td className="py-1 align-bottom">
                      {row.figure && (
                        <span
                          dir="ltr"
                          className={cn('block text-center tabular-nums', look.figure)}
                          data-column="amount"
                        >
                          {row.figure.text}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          <div className="mt-16 break-inside-avoid" data-testid="signature">
            <p data-testid="signature-date">
              {CAPTIONS.date}: {signatureDate ?? <Blank className="w-40" />}
            </p>
            <div className="mt-10 flex flex-wrap justify-around gap-8">
              {(signature.signatories.length > 0
                ? signature.signatories
                : [{ name: '', title: '' }]
              ).map((signatory, index) => (
                <div key={index} className="flex w-56 flex-col gap-1" data-testid="signatory">
                  <p>
                    {CAPTIONS.role}:{' '}
                    {signatory.title ? (
                      <span data-testid="signatory-role">
                        <bdi dir={textDirection(signatory.title, 'rtl')}>{signatory.title}</bdi>
                      </span>
                    ) : (
                      <Blank className="w-32" />
                    )}
                  </p>
                  <p>
                    {CAPTIONS.name}:{' '}
                    {signatory.name ? (
                      <span className="font-bold" data-testid="signatory-name">
                        <bdi dir={textDirection(signatory.name, 'rtl')}>
                          {keepAbbreviationStops(signatory.name)}
                        </bdi>
                      </span>
                    ) : (
                      <Blank className="w-32" />
                    )}
                  </p>
                  <p className="mt-8">
                    {CAPTIONS.signature}: <Blank className="w-32" />
                  </p>
                </div>
              ))}
            </div>
          </div>
        </FormSheet>
      </ReloadingFade>
    </div>
  );
}
