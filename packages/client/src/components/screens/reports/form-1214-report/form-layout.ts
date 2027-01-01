/**
 * The printed form 1214 (the 2025 edition), as the page lays it out: the parts in the form's order,
 * each line with its code and the form's own wording. The form is an official Hebrew document, so
 * its text is Hebrew in both interface languages and is not translated.
 *
 * Lines that the transmitted file takes for the tax year only from 2025 carry `sinceYear`: an
 * earlier year's layout refuses their codes, so the page leaves them out.
 */

/** A value a coded line accepts, with the form's wording for it. */
export type Form1214Choice = { value: string; label: string };

export type Form1214Line = {
  /** The 3-digit record 1000 code. */
  code: string;
  /** The line's wording on the form. `{year}`, `{nextYear}` and `{previousYear}` are filled in. */
  label: string;
  /** The smaller print under the wording. */
  note?: string;
  /** Numbers of the form's notes (הערות) the line refers to. */
  footnotes?: readonly number[];
  /**
   * How the line is filled in: an amount in shekels (the default), a whole number, or one of the
   * values the form lists.
   */
  kind?: 'amount' | 'count' | 'choice';
  choices?: readonly Form1214Choice[];
  /** The first tax year whose file takes the code. */
  sinceYear?: number;
  /**
   * The report sets the code by itself and refuses an override: from the R&D investments, from the
   * answers of part A, or from the capital-gains appendices.
   */
  derivedFrom?: 'rdInvestments' | 'opinionAndPosition' | 'accountingStandards' | 'capitalGains';
  /** The line is filled from form 1344 (losses carried forward) unless it is filled in here. */
  fromForm1344?: true;
  /**
   * The line also asks how many certificates are attached ("מצורפים ___ אישורים"): the member of
   * the profile's `attachments` block that holds the number.
   */
  attachmentsCount?: 'donationReceiptsCount' | 'withholdingCertificatesCount';
};

/** Lines the form prints under one side heading (e.g. "מפעל מועדף"). */
export type Form1214LineGroup = { title?: string; lines: readonly Form1214Line[] };

/** What the page adds to a part besides its coded lines. */
export type Form1214PartExtra = 'otherTaxableIncome' | 'capitalGainsSummary';

export type Form1214Part = {
  /** The element id of the part's card, and the part's key. */
  id: string;
  /** The part's letter on the form (ו, ז, ...); none for the transmitter's box. */
  letter?: string;
  title: string;
  /** The smaller print beside the title. */
  subtitle?: string;
  groups: readonly Form1214LineGroup[];
  extra?: Form1214PartExtra;
};

const range = (from: number, to: number): Form1214Choice[] =>
  Array.from({ length: to - from + 1 }, (_, index) => {
    const value = String(from + index);
    return { value, label: value };
  });

const percentChoices = (...rates: Array<[value: string, percent: string]>): Form1214Choice[] =>
  rates.map(([value, percent]) => ({ value, label: `${percent}%` }));

/** Parts ו to יח of the form (its second page), then the transmitter's box of the third page. */
export const FORM_1214_AMOUNT_PARTS: readonly Form1214Part[] = [
  {
    id: 'part-6',
    letter: 'ו',
    title: 'הכנסה חייבת',
    subtitle: '(לאחר תיאומים הדרושים על פי כל דין)',
    extra: 'otherTaxableIncome',
    groups: [
      { lines: [{ code: '020', label: 'רגילה בשיעור של 23%' }] },
      {
        title: 'ממפעל מאושר/מוטב/מועדף מיוחד/חברת משקיעי חוץ',
        lines: [
          { code: '030', label: 'בשיעור של 23%', footnotes: [1, 3] },
          { code: '031', label: 'הכנסה', footnotes: [1, 2, 3, 4] },
          {
            code: '033',
            label: 'שיעור מס',
            footnotes: [2],
            kind: 'choice',
            choices: percentChoices(
              ['5', '5'],
              ['8', '8'],
              ['10', '10'],
              ['115', '11.5'],
              ['15', '15'],
              ['20', '20'],
            ),
          },
        ],
      },
      {
        title: 'מפעל מועדף',
        lines: [
          { code: '039', label: 'בשיעור של 7.5% אזור פיתוח א', footnotes: [1] },
          { code: '040', label: 'בשיעור של 16% אזור אחר', footnotes: [1] },
        ],
      },
      {
        title: 'מפעל טכנולוגי',
        lines: [
          { code: '151', label: 'בשיעור של 7.5% אזור פיתוח א', footnotes: [1] },
          { code: '152', label: 'בשיעור של 12% אזור אחר', footnotes: [1] },
          { code: '163', label: 'בשיעור של 6% מועדף מיוחד', footnotes: [1] },
        ],
      },
      {
        title: 'בניין להשכרה',
        lines: [
          { code: '043', label: 'הכנסה', footnotes: [5] },
          {
            code: '063',
            label: 'שיעור מס (10%, 11%, 15%, 18%)',
            kind: 'choice',
            choices: percentChoices(['10', '10'], ['11', '11'], ['15', '15'], ['18', '18']),
          },
        ],
      },
      {
        title: 'בניין לשכירות מוסדית',
        lines: [
          { code: '187', label: 'הכנסה', footnotes: [5] },
          {
            code: '188',
            label: 'שיעור מס (5%, 7%, 9%, 11%)',
            kind: 'choice',
            choices: percentChoices(['5', '5'], ['7', '7'], ['9', '9'], ['11', '11']),
          },
        ],
      },
      {
        lines: [
          {
            code: '023',
            label: 'דיבידנד ממפעל מאושר/מוטב או שנתקבל מתוך דיבידנד כאמור בשיעור 15%',
          },
          {
            code: '061',
            label: 'דיבידנד ממפעל מאושר/מוטב או שנתקבל מתוך דיבידנד כאמור בשיעור 20%',
          },
          { code: '155', label: 'דיבידנד בשיעור מס חברות (23%)' },
          {
            code: '024',
            label: 'דיבידנד והכנסות אחרות החייבים במס בשיעור של 25%',
            footnotes: [4],
          },
          {
            code: '157',
            label: 'דיבידנד והכנסות אחרות החייבים במס בשיעור של 30%',
            footnotes: [4],
          },
          {
            code: '073',
            label: 'סכום הרווחים העודפים לפי סעיף 81ב(א) בשיעור מס של 2%',
            sinceYear: 2025,
          },
        ],
      },
    ],
  },
  {
    id: 'part-7',
    letter: 'ז',
    title: 'רווח הון ושבח מקרקעין',
    extra: 'capitalGainsSummary',
    groups: [
      {
        lines: [
          {
            code: '028',
            label: 'מספר טופסי רווח הון ושבח שצורפו לרבות מניירות ערך',
            kind: 'count',
            derivedFrom: 'capitalGains',
          },
          { code: '027', label: 'סכומי מכירות', note: '(לא כולל רווח הון מניירות ערך סחירים)' },
          {
            code: '029',
            label: 'סכום המכירות מניירות ערך סחירים',
            note: '(מצורפים נספח ג, נספח ג(1) ונספח ג(2))',
          },
        ],
      },
    ],
  },
  {
    id: 'part-8',
    letter: 'ח',
    title: 'מוסד כספי',
    groups: [
      {
        lines: [
          { code: '032', label: 'רווח של מוסד כספי כמשמעותו בחוק מס ערך מוסף' },
          { code: '064', label: 'רווח נוסף של בנק בהיקף גדול בשיעור של 6%' },
        ],
      },
    ],
  },
  {
    id: 'part-9',
    letter: 'ט',
    title: 'הכנסות חו"ל',
    groups: [
      {
        lines: [
          {
            code: '290',
            label: 'סה"כ הכנסות חו"ל',
            note: '(מצורף נספח ד\'. בנוסף לנספח יירשמו הכנסות חו"ל בסעיפי דו"ח זה)',
          },
        ],
      },
    ],
  },
  {
    id: 'part-10',
    letter: 'י',
    title: 'מסלול חלופי/הכנסה מוטבת',
    groups: [
      {
        lines: [
          {
            code: '127',
            label: 'הכנסה פטורה ממפעל מאושר במסלול החלופי/ממפעל מוטב בשנת המס',
            footnotes: [6],
          },
          { code: '227', label: 'יתרת הכנסה שהופטרה במסלול חלופי/במפעל מוטב וטרם חולקה' },
        ],
      },
    ],
  },
  {
    id: 'part-11',
    letter: 'יא',
    title: 'רווחים כלואים',
    subtitle: '(לפי תיקון 74 והוראת השעה)',
    groups: [
      {
        lines: [
          { code: '217', label: 'הכנסה צבורה עד 31.12.2020', note: '(מתוך טופס 969א מצורף)' },
          { code: '218', label: 'הכנסה צבורה נבחרת', note: '(מתוך טופס 969א מצורף)' },
          {
            code: '219',
            label: 'המס התיאורטי שהיה חל על החברה לפי סעיף 47',
            note: '(מתוך טופס 969א מצורף)',
          },
          { code: '221', label: 'סכום ההשקעה המיועדת', note: '(מתוך טופס 969א מצורף)' },
          { code: '121', label: 'סכום ההשקעה המצטברת', note: '(מתוך טופס 970א מצורף)' },
        ],
      },
    ],
  },
  {
    id: 'part-12',
    letter: 'יב',
    title: 'הכנסה פטורה',
    groups: [
      {
        lines: [
          { code: '209', label: 'הכנסה פטורה לרבות דיבידנד פטור' },
          {
            code: '068',
            label:
              'דיבידנד פטור מרווחי מפעל מועדף, טכנולוגי או מרווחי מפעל מוטב/מאושר בהתאם לתיקון 68',
          },
        ],
      },
    ],
  },
  {
    id: 'part-13',
    letter: 'יג',
    title: 'הפסדים ופרטים נוספים',
    groups: [
      {
        lines: [
          { code: '271', label: 'חלוקות שקיבלתי מנאמנות (פטורות/חייבות)' },
          { code: '286', label: 'הפסד עסקי שקוזז מהכנסות השנה' },
          {
            code: '211',
            label: 'הפסד הון שקוזז השנה מהשקעה מזכה במניות חברת מו"פ לפי סעיף 92א לפקודה',
          },
        ],
      },
      {
        title: 'הפסדים שלא קוזזו להעברה לשנת המס {nextYear}',
        lines: [
          { code: '086', label: 'הפסד מעסק', fromForm1344: true },
          { code: '126', label: 'הפסד מנכס בית', fromForm1344: true },
          { code: '225', label: 'הפסד הון', fromForm1344: true },
          { code: '160', label: 'הפסד הון מניירות ערך שנוצר עד 31.12.2005', fromForm1344: true },
          { code: '096', label: 'הפסד ריאלי מניירות ערך משנת 2005', fromForm1344: true },
          { code: '299', label: 'הפסד חו"ל להעברה', note: "(כמפורט בנספח ד')" },
          { code: '164', label: 'הפסד ממפעל טכנולוגי', fromForm1344: true },
          {
            code: '065',
            label: 'הפסד אחר המוגבל בקיזוז',
            note: 'מצורף טופס 1344',
            fromForm1344: true,
          },
        ],
      },
    ],
  },
  {
    id: 'part-14',
    letter: 'יד',
    title: 'הכנסה מועברת לאחרים',
    groups: [
      {
        lines: [
          {
            code: '062',
            label:
              'הכנסה מועברת לפי סעיף 62 (אגודה שיתופית חקלאית) או לפי סעיף 23 לחוק עידוד תעשייה',
          },
          { code: '080', label: 'הכנסה מועברת לפי סעיף 64א', note: '(חברה משפחתית)' },
          { code: '084', label: 'הכנסה מועברת לפי סעיף 64', note: '(חברת בית)' },
          { code: '159', label: 'הכנסה מועברת לפי סעיף 62א(א)' },
          { code: '166', label: 'הכנסה מועברת לפי סעיף 62א(א1 + א2)', sinceYear: 2025 },
        ],
      },
    ],
  },
  {
    id: 'part-15',
    letter: 'טו',
    title: 'מחזור (ללא מע"מ) ונתונים נוספים',
    groups: [
      {
        lines: [
          { code: '094', label: 'מחזור (ללא מע"מ)', footnotes: [7] },
          { code: '088', label: 'סך הרווח הגולמי', note: '(מסחרי ויצרני)' },
          { code: '097', label: 'שווי המלאי לתום שנת המס' },
          {
            code: '167',
            label: 'סכום הרווחים העודפים כהגדרתם בסעיף 81ב(א) לפקודה',
            sinceYear: 2025,
          },
          {
            code: '169',
            label: 'סכום הרווחים הנצברים בתום השנה הקודמת כהגדרתם בסעיף 81א לפקודה',
            sinceYear: 2025,
          },
        ],
      },
    ],
  },
  {
    id: 'part-16',
    letter: 'טז',
    title: 'הוצאות מיוחדות, ניכויים וזיכויים',
    groups: [
      {
        lines: [
          {
            code: '070',
            label: "תרומות לפי ס' 46",
            note: '(הסכום ששולם בשנת המס למוסדות בישראל בלבד)',
            attachmentsCount: 'donationReceiptsCount',
          },
          { code: '185', label: 'תרומות למוסדות בארה"ב, מוגבל ל-25% מהכנסה בארה"ב' },
          {
            code: '069',
            label: 'תרומות שנדרשו בשלוש השנים הקודמות, עלו על התקרה ולא ניתן לגביהן זיכוי',
          },
          {
            code: '165',
            label: 'סך השקעות בחברות מו"פ לפי סעיף 2 לחוק בהתאם לטופס 991 המצורף',
            derivedFrom: 'rdInvestments',
          },
          {
            code: '105',
            label: 'הניכוי המגיע בעד השתתפות במימון מחקר מדעי לפי סעיף 20א',
            note: '(שלא בתחום מפעלך)',
          },
          { code: '106', label: 'ניכוי מההכנסה בגין השקעה בסרטים' },
          {
            code: '107',
            label: 'ניכוי מההכנסה בגין השקעה בחיפושי נפט',
            note: '(מצורף טופס 858ח)',
          },
          { code: '072', label: 'הוצאות עודפות לפי סעיף 181ב' },
          {
            code: '081',
            label: '"תשלומים לבעלי שליטה" כמשמעותם בסעיף 175(ג)',
            footnotes: [8],
          },
        ],
      },
    ],
  },
  {
    id: 'part-17',
    letter: 'יז',
    title: 'דיבידנד שחולק',
    groups: [
      {
        lines: [
          { code: '141', label: 'מספר חלוקות', kind: 'count' },
          { code: '142', label: 'סה"כ דיבידנד שחולק' },
          { code: '148', label: 'דיבידנד שחולק מרווחי שיערוך', note: '(מתוך סה"כ הדיבידנד)' },
          {
            code: '149',
            label: 'דיבידנד שחולק ממפעל מועדף/טכנולוגי',
            note: '(מתוך סה"כ הדיבידנד)',
          },
          { code: '170', label: 'דיבידנד שחולק בהתאם להוראת השעה', sinceYear: 2025 },
          { code: '171', label: 'דיבידנד שחולק לפי סעיף 81ב(ב)(2)', sinceYear: 2025 },
          { code: '173', label: 'דיבידנד שחולק לפי סעיף 81ב(ב)(3)', sinceYear: 2025 },
          { code: '175', label: 'דיבידנד שחולק לפי סעיף 62א(ג2)(5)', sinceYear: 2025 },
          { code: '143', label: 'סה"כ סכום שנוכה במקור' },
          {
            code: '047',
            label: 'מס חברות בגין חלוקת דיבידנד מהכנסה פטורה במסלול חלופי/ממפעל מוטב',
            footnotes: [6],
          },
        ],
      },
    ],
  },
  {
    id: 'part-18',
    letter: 'יח',
    title: 'תשלומים',
    groups: [
      {
        lines: [
          {
            code: '010',
            label: 'מס הכנסה שנוכה במקור מהחברה מההכנסות הכלולות בדוח זה',
            note: '(ללא מס ששולם בחו"ל)',
            attachmentsCount: 'withholdingCertificatesCount',
          },
          {
            code: '012',
            label: 'תשלומים (מקדמות) בגין הוצאות עודפות ע"ח שנת המס {year}',
            note: '(מצורף אישור)',
          },
          {
            code: '113',
            label:
              'מקדמות בגין הוצאות עודפות ששולמו החל מש"מ 1999 ועד ש"מ {previousYear} וטרם קוזזו מהמס',
            footnotes: [9],
          },
          {
            code: '013',
            label: 'מקדמות בגין הוצאות עודפות ששולמו עד לש"מ 1998 (כולל) וטרם קוזזו מהמס',
            footnotes: [9],
          },
          {
            code: '011',
            label: 'סה"כ מס שבח שנקבע בשומת מס שבח',
            note: '(יש לרשום הסכום שנקבע - קרן בלבד)',
          },
          {
            code: '091',
            label: 'הפרשי שער על תשלומי מס של יהלומנים',
            note: '(יש לצרף פירוט החישוב)',
            footnotes: [10],
          },
        ],
      },
    ],
  },
  {
    id: 'part-transmitter',
    title: 'לשימוש המשדר',
    groups: [
      {
        lines: [
          { code: '015', label: 'חודש מאזן', kind: 'choice', choices: range(1, 12) },
          { code: '115', label: 'מספר חדשים בשנת המס', kind: 'choice', choices: range(1, 24) },
          {
            code: '018',
            label: 'קוד סוג חברה',
            kind: 'choice',
            choices: [
              { value: '2', label: 'מפעל מאושר/מוטב/מועדף/טכנולוגי' },
              { value: '3', label: 'מוסד כספי' },
              { value: '4', label: 'אחר' },
              { value: '5', label: 'מפעל מאושר/מוטב בשנת הטבה אחרונה' },
              { value: '6', label: 'מפעל מאושר/מוטב בשנה שלפני שנת הטבה האחרונה' },
              { value: '7', label: 'חברת בית' },
            ],
          },
          {
            code: '102',
            label: 'מפעל מוטב/מועדף',
            kind: 'choice',
            choices: [
              { value: '1', label: 'נתבעו הטבות כמפעל מוטב' },
              { value: '2', label: 'שנת הדו"ח היא שנת הבחירה' },
              { value: '3', label: 'קבלן משנה' },
              { value: '4', label: 'נתבעו הטבות כמפעל מועדף' },
              { value: '5', label: 'נתבעו הטבות כמפעל טכנולוגי' },
              { value: '6', label: 'מועדף וטכנולוגי' },
              { value: '9', label: 'לא צורפו טפסים' },
            ],
          },
          {
            code: '101',
            label: 'אישור ביצוע ממרכז ההשקעות',
            kind: 'choice',
            choices: [
              { value: '1', label: 'יש' },
              { value: '9', label: 'אין' },
            ],
          },
          {
            code: '263',
            label: 'פעולה חייבת בדיווח/מחירי העברה',
            kind: 'choice',
            choices: [
              { value: '1', label: 'פעולה חייבת' },
              { value: '2', label: 'עסקאות סעיף 85א' },
              { value: '3', label: 'שניהם' },
              { value: '9', label: 'אין' },
            ],
          },
          {
            code: '273',
            label: 'חוות דעת/עמדה',
            kind: 'choice',
            derivedFrom: 'opinionAndPosition',
            choices: [
              { value: '1', label: 'חוות דעת חייבת' },
              { value: '2', label: 'עמדה חייבת' },
              { value: '3', label: 'שניהם' },
              { value: '9', label: 'אין' },
            ],
          },
          {
            code: '122',
            label: 'עודפות טופס 1227 - הוגש',
            kind: 'choice',
            choices: [
              { value: '1', label: 'כן' },
              { value: '2', label: 'לא' },
            ],
          },
          {
            code: '014',
            label: 'ניכויים במקור גבוהים מההכנסות',
            kind: 'choice',
            choices: [
              { value: '1', label: 'שדה 010 גדול מסה"כ הכנסות' },
              { value: '2', label: 'שדה 012 גדול משדה 072' },
              { value: '12', label: 'שני המצבים לעיל מתקיימים' },
            ],
          },
          {
            code: '008',
            label: 'תקנים חשבונאים',
            kind: 'choice',
            derivedFrom: 'accountingStandards',
            choices: [{ value: '1', label: 'IFRS ו/או תקני חשבונאות ישראליים המבוססים עליהם' }],
          },
          {
            code: '259',
            label: 'סיום בנייה - מספר טפסי 702',
            kind: 'choice',
            choices: range(1, 12),
          },
          {
            code: '226',
            label: "קיבוץ לפי ט' 1228",
            kind: 'choice',
            choices: [
              { value: '1', label: 'סעיפים 54-58א' },
              { value: '2', label: 'סעיף 60א' },
              { value: '3', label: 'סעיף 60ב' },
              { value: '4', label: 'חבר בני אדם' },
              { value: '9', label: 'אגודה שיתופית אחרת (לא קיבוץ)' },
            ],
          },
          {
            code: '108',
            label: 'דוח מאוחד',
            kind: 'choice',
            choices: [
              { value: '1', label: 'דו"ח מאוחד' },
              { value: '2', label: 'הכנסה מועברת לחברת האם' },
            ],
          },
          {
            code: '162',
            label: 'קבוצה רב לאומית',
            kind: 'choice',
            choices: [
              { value: '1', label: 'קבוצה רב לאומית סעיף 85א' },
              { value: '9', label: 'אין' },
            ],
          },
          { code: '045', label: 'הכנסה חריגה' },
          { code: '046', label: 'מס חריג' },
        ],
      },
    ],
  },
];

/** The notes (הערות) of the form's third page, by number. */
export const FORM_1214_FOOTNOTES: ReadonlyArray<{ number: number; text: string }> = [
  {
    number: 1,
    text: 'תנאי לקבלת ההטבות: במפעל מאושר - יש לצרף העתק מאישור ביצוע התכנית שהוצא ע"י הרשות להשקעות. במפעל מוטב/מועדף/טכנולוגי - יש לצרף טפסים כחוק. בהעדר העתק אישור/טפסים כאמור, תחשב ההכנסה כהכנסה רגילה.',
  },
  {
    number: 2,
    text: 'יש לציין את שיעור המס החל על מפעל מועדף מיוחד - 5% או 8%, "מפעל מוטב" - 11.5% או את שיעור מס החברות בהתאם לשיעור השקעת החוץ בחברה: שיעור השקעת חוץ מ-49% עד פחות מ-74% - 20% מס חברות; מ-74% עד פחות מ-90% - 15% מס חברות; מ-90% ויותר - 10% מס חברות.',
  },
  {
    number: 3,
    text: 'לרבות הכנסה פטורה ב"מסלול החלופי"/במפעל מוטב המחוייבת במס בשל חלוקתה.',
  },
  {
    number: 4,
    text: 'חל גם על דיבידנד שקבלה חברה תושבת חוץ/חברה משפחתית/חברה רגילה שפסקה השנה להיות משפחתית.',
  },
  {
    number: 5,
    text: 'בניין להשכרה/בניין חדש להשכרה/בניין לשכירות מוסדית כהגדרתו בסעיף 53א לחוק עידוד השקעות הון. יש לצרף העתק של כתב אישור שהוצא ע"י מנהלת הרשות להשקעות ולפיתוח התעשיה והכלכלה.',
  },
  {
    number: 6,
    text: 'חובה לצרף פירוט בנספח לחישוב הכנסה ממפעל מאושר במסלול חלופי/הכנסה ממפעל מוטב ודיבידנד שחולק ממנה (טופס 1214ב). הכנסה שהופטרה ב"מסלול חלופי"/מפעל מוטב אך חולקה בשנת המס, תדווח בשדות 030, 031, לפי העניין. מס חברות בגין הכנסה שחולקה ידווח בשדה 047.',
  },
  {
    number: 7,
    text: 'למעט מחזור שנכלל אצל בעלי המניות המהותיים שחל עליהם סעיף 62א לפקודה.',
  },
  { number: 8, text: 'לרבות התשלומים שנתבעו בשנת המס כהוצאה לפי סעיף 18(ב).' },
  { number: 9, text: 'חובה לצרף פירוט החישוב לפי שנים והצהרה בטופס 1227.' },
  {
    number: 10,
    text: 'במקרה של הפרשי שער שליליים, יש לרשום את הסכום בשדה 191 (הנמצא בשדות נוספים שאינם בדוח) ולא בשדה 091.',
  },
];

/** Whether the file of `year` takes the line. */
export function isForm1214LineInYear(line: Form1214Line, year: number): boolean {
  return line.sinceYear === undefined || year >= line.sinceYear;
}

/** The lines of a part the file of `year` takes, in the form's order. */
export function form1214PartLines(part: Form1214Part, year: number): Form1214Line[] {
  return part.groups.flatMap(group => group.lines.filter(line => isForm1214LineInYear(line, year)));
}

/** Every line of the form the file of `year` takes, in the form's order. */
export function form1214Lines(year: number): Form1214Line[] {
  return FORM_1214_AMOUNT_PARTS.flatMap(part => form1214PartLines(part, year));
}

/** A line's wording for `year`: the years the form prints in it are filled in. */
export function form1214Text(text: string, year: number): string {
  return text
    .replaceAll('{year}', String(year))
    .replaceAll('{nextYear}', String(year + 1))
    .replaceAll('{previousYear}', String(year - 1));
}

/**
 * The form's wording for the value of a coded line (`1 - קבוצה רב לאומית סעיף 85א`); the bare value
 * when the form does not list it.
 */
export function form1214ChoiceText(line: Form1214Line, value: string): string {
  const choice = line.choices?.find(option => option.value === value);
  return choice && choice.label !== choice.value ? `${choice.value} - ${choice.label}` : value;
}
