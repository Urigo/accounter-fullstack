/**
 * The fixed Hebrew captions of the printed financial statements that the server's document does
 * not carry. The document is Hebrew whatever the interface language is, so none of these goes
 * through `t()`. The captions the server sends (`titles`) are not repeated here.
 */
export const DOCUMENT_CAPTIONS = {
  /** the mark of a document that is not final */
  draft: 'טיוטה',
  /** before the company's registration number */
  registrationNumber: 'ח.פ.',
  /** before the balance sheet date: "ליום 31 בדצמבר 2025" */
  asOf: 'ליום',
  /** the last day of a year, before the year */
  yearEnd: '31 בדצמבר',
  /** over the year columns of the profit and loss */
  yearEnded: 'לשנה שהסתיימה ביום 31 בדצמבר',
  /** before the date the statements were approved on */
  approvalDate: 'תאריך אישור הדוחות הכספיים',
  /** before the date of the auditor's report */
  date: 'תאריך',
  months: [
    'ינואר',
    'פברואר',
    'מרץ',
    'אפריל',
    'מאי',
    'יוני',
    'יולי',
    'אוגוסט',
    'ספטמבר',
    'אוקטובר',
    'נובמבר',
    'דצמבר',
  ],
} as const;

/**
 * The captions the document prints when the settings give no others, as the server holds them
 * (`STATEMENTS_CAPTIONS`, `currencyCaption` and `INTEGRAL_NOTES_LINE` in the financial statements
 * module). They are shown only as the placeholders of the settings form: the document itself
 * prints the captions the server sends.
 */
export const DEFAULT_TITLES = {
  document: 'דוחות כספיים',
  balanceSheet: 'מאזן',
  profitAndLoss: 'דוח רווח והפסד',
  notes: 'ביאורים לדוחות הכספיים',
  contents: 'תוכן העניינים',
  note: 'ביאור',
  currency: 'ש"ח',
} as const;

export const DEFAULT_INTEGRAL_NOTES_LINE =
  'הביאורים המצורפים מהווים חלק בלתי נפרד מהדוחות הכספיים.';
