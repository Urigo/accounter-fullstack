/**
 * The rows of form 1323 as the official form prints them: the Hebrew captions, the numbers beside
 * the amounts and the field of form 1214 each amount joins. The form is Hebrew in both languages.
 * The fields are those of the server's `form-1323-cells.helper.ts`.
 */

export type IncomeRow = {
  caption: string;
  /** The rate the caption ends with: the corporate tax rate of the year, or a fixed one */
  rate: 'CORPORATE' | string;
  /** The number of the form's note on the caption */
  note?: number;
  income: string;
  tax: string;
  /** The field of form 1214 that the income joins */
  joins: string;
  /** The amount joins form 1214 with the foreign tax added to it */
  withTax?: boolean;
};

export const INCOME_ROWS: readonly IncomeRow[] = [
  {
    caption: 'מעסק, משלח יד או עסקת אקראי',
    rate: 'CORPORATE',
    note: 6,
    income: '420',
    tax: '401',
    joins: '020',
  },
  {
    caption: 'מריבית, הפרשי הצמדה או דמי ניכיון',
    rate: 'CORPORATE',
    income: '423',
    tax: '403',
    joins: '020',
  },
  {
    caption: 'מדיבידנד',
    rate: 'CORPORATE',
    note: 7,
    income: '426',
    tax: '404',
    joins: '155',
    withTax: true,
  },
  { caption: 'מאחוזת בית', rate: 'CORPORATE', income: '427', tax: '405', joins: '020' },
  { caption: 'מנכסים אחרים', rate: 'CORPORATE', income: '430', tax: '406', joins: '020' },
  {
    caption: 'מפטנט, זכויות יוצרים, מדגם, עיצוב',
    rate: 'CORPORATE',
    income: '431',
    tax: '407',
    joins: '020',
  },
  { caption: 'מדיבידנד', rate: '25%', income: '424', tax: '409', joins: '024' },
  {
    caption: 'מדיבידנד, שההכנסה ממנה חולק, חוייבה במס חברות',
    rate: '25%',
    note: 8,
    income: '432',
    tax: '410',
    joins: '024',
  },
  {
    caption: 'מהימורים, הגרלות ופרסים',
    rate: 'CORPORATE',
    income: '433',
    tax: '411',
    joins: '020',
  },
  {
    caption: 'ממפעל מועדף אזור פיתוח א',
    rate: '7.5%',
    income: '461',
    tax: '462',
    joins: '039',
  },
  { caption: 'ממפעל מועדף אזור אחר', rate: '16%', income: '447', tax: '449', joins: '040' },
  {
    caption: 'ממפעל טכנולוגי אזור פיתוח א',
    rate: '7.5%',
    income: '450',
    tax: '452',
    joins: '151',
  },
  { caption: 'ממפעל טכנולוגי אזור אחר', rate: '12%', income: '454', tax: '456', joins: '152' },
  {
    caption: 'ממפעל טכנולוגי מועדף מיוחד',
    rate: '6%',
    income: '458',
    tax: '460',
    joins: '163',
  },
];

export const CAPITAL_GAIN_ROWS = [
  {
    caption:
      'סך המכירות מרווח הון לפי חלק ה לפקודה למעט רווח הון מני״ע סחירים (כפי שנרשם בטופס 1399ח)',
    income: '438',
    tax: '428',
  },
  {
    caption: 'סך המכירות מרווח הון מני״ע סחירים (כפי שנרשם בטופס 1322)',
    income: '439',
    tax: '429',
  },
] as const;

export const LOSS_ROWS = [
  { caption: 'הפסד מעסק או ממשלח יד (ללא ״עסק נשלט״)', field: '486' },
  { caption: 'הפסד מעסק או ממשלח יד מ״עסק נשלט״', field: '480' },
  { caption: 'הפסד מהכנסה פסיבית', field: '481' },
  { caption: 'הפסד הון מחו״ל', field: '425' },
] as const;

/** The first year whose foreign tax and unused credit the form of `year` takes */
export const firstCreditYear = (year: number) => year - 5;

/** The notes at the foot of the form, numbered from 1 */
export const notesOf = (year: number): readonly string[] => [
  'בהתאם לכללי מס הכנסה (המרה לשקלים חדשים של סכומים שמקורם מחוץ לישראל), התשס״ד - 2003.',
  'הכנסה לאחר ניכויים, קיזוזים ופטורים',
  'על סמך אישורים מצורפים בלבד',
  `כולל עודף זיכוי שנוצר בשנות מס ${firstCreditYear(year)} - ${year - 1} וטרם נוצל, כאמור בסעיף 205א לפקודה, לא כולל מסים עירוניים ששולמו בחו״ל.`,
  'יש לרשום את שם המדינה ממנה התקבלה ההכנסה.',
  'אם יושם סעיף 207א לפקודה, החברה מחלקת הדיבידנד תכלול גם את המס שנכתה במקור מחוץ לישראל.',
  'סעיף 203 וסעיף 126 לפקודה (זיכוי עקיף).',
  'יירשם בזיכוי מיסי חוץ מס החברות שבו חוייב בישראל חבר בני האדם מחלק הדיבידנד על ההכנסה ממנה שולם הדיבידנד.',
];
