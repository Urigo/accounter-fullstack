import type { ScreenName } from './landing-screens.js';
import type { FaqEntry, LandingLang, TopicId } from './landing-seo.js';

/**
 * The text of the topic pages, in both languages. Titles and descriptions for search engines are in
 * `landing-seo.ts`.
 *
 * Two kinds of claim are made here. What the law or the Tax Authority asks for comes from the
 * authority's own pages, listed under `sources` and dated by `checked`: read them again and move the
 * date when a rule changes. What Accounter does is about something on `main`, and `limits` says
 * what it does not do, so nobody counts on a filing it does not make.
 */

export type TopicSection = {
  title: string;
  paragraphs: string[];
  /** A reference table: a code, set left to right in mono, and what it means. */
  table?: { columns: { code: string; what: string }; rows: { code: string; what: string }[] };
};

export type TopicContent = {
  heading: string;
  intro: string;
  /** The short answers, for a reader who came with one question. */
  facts: { label: string; value: string }[];
  sections: TopicSection[];
  product: { title: string; points: string[]; limits: string; screen?: ScreenName };
  faq: FaqEntry[];
  sources: { label: string; url: string }[];
};

export type TopicPageText = {
  checked: string;
  disclaimer: string;
  productLabel: string;
  sourcesTitle: string;
  questionsTitle: string;
  moreTitle: string;
  access: { title: string; description: string; action: string };
};

const GOV = 'https://www.gov.il';
const SOURCES = {
  detailedVat: `${GOV}/he/service/detailed-vat-reporting`,
  detailedVatNotice: `${GOV}/he/pages/pa280825-1`,
  pcnStructure: `${GOV}/BlobFolder/generalpage/tax-vat-online-invoice-reporting/en/IncomeTax_IncomeTaxSoftwareHousesInfo_874-eng.pdf`,
  uniformInstructions: `${GOV}/BlobFolder/service/registration-software-designed-managing-computerized-accounting-system/he/Service_Pages_Income_tax_horaot-131.pdf`,
  uniformGuide: `${GOV}/BlobFolder/generalpage/construction-single-format-generation-module/he/Guides_IncomeTax_Construction-single-format-generation-module-2019.pdf`,
  uniformSending: `${GOV}/BlobFolder/generalpage/hor-software-other/he/IncomeTax_software-houses-100326-1.pdf`,
  annualReturn: `${GOV}/he/service/reporting-and-payment-annual-tax-report-2025-companies`,
  form6111: `${GOV}/he/service/itc6111`,
} as const;

export const TOPIC_PAGE_TEXT: Record<LandingLang, TopicPageText> = {
  he: {
    checked: 'הכללים נבדקו מול פרסומי רשות המסים בדצמבר 2026.',
    disclaimer: 'זה מידע כללי ולא ייעוץ מס. לפני הגשה, בדקו עם רואה החשבון או יועץ המס שלכם.',
    productLabel: 'ב־Accounter',
    sourcesTitle: 'מקורות',
    questionsTitle: 'שאלות',
    moreTitle: 'עוד דיווחים',
    access: {
      title: 'רוצים לראות את זה על הספרים שלכם?',
      description: 'סביבת עבודה נפתחת לפי בקשה. הקוד פתוח, ואפשר גם להריץ אותו לבד.',
      action: 'איך מקבלים גישה',
    },
  },
  en: {
    checked: 'Rules checked against the Tax Authority’s publications in December 2026.',
    disclaimer:
      'This is general information, not tax advice. Check with your accountant or tax adviser before you file.',
    productLabel: 'In Accounter',
    sourcesTitle: 'Sources',
    questionsTitle: 'Questions',
    moreTitle: 'Other filings',
    access: {
      title: 'Want to see it on your own books?',
      description:
        'A workspace is opened on request. The code is open, so you can also run it yourself.',
      action: 'How to get access',
    },
  },
};

export const TOPIC_CONTENT: Record<LandingLang, Record<TopicId, TopicContent>> = {
  he: {
    pcn874: {
      heading: 'קובץ PCN874: הדיווח המפורט למע״מ',
      intro:
        'דוח מע״מ רגיל מדווח סכומים. הדיווח המפורט מוסיף להם את החשבוניות עצמן: שורה לכל חשבונית, בקובץ טקסט אחד שנקרא PCN874.',
      facts: [
        {
          label: 'מי מגיש',
          value: 'עוסקים וחברות שמחזור העסקאות השנתי שלהם עולה על 500,000 ₪.',
        },
        { label: 'עד מתי', value: 'עד ה־23 בחודש שאחרי תקופת הדיווח, יחד עם התשלום.' },
        { label: 'איך', value: 'באופן מקוון, באתר רשות המסים.' },
        {
          label: 'מה מגישים',
          value: 'קובץ טקסט: כותרת עם הסיכומים, שורה לכל חשבונית ורשומת סיום.',
        },
      ],
      sections: [
        {
          title: 'מי חייב בדיווח מפורט',
          paragraphs: [
            'הסף ירד ל־500,000 ₪ מחזור עסקאות בשנה. על חברות הוא חל מהדוח של ספטמבר 2025.',
            'על עוסק שהוא יחיד הוא חל מהדוח של ינואר 2026. יחיד רשאי לא לפרט חשבוניות עד 5,000 ₪ לפני מע״מ, אם הוא מדווח את הסכום הכולל שלהן. מי שלפחות 90% מחשבוניות התשומות שלו ב־2025 היו קטנות כאלה יכול לבקש ממשרד מע״מ האזורי לדחות את החובה ל־1.1.2027. ההקלות האלה לא חלות על חברות.',
          ],
        },
        {
          title: 'מה כתוב בקובץ',
          paragraphs: [
            'הכותרת מתחילה באות O ונושאת את מספר העוסק, החודש והסיכומים: עסקאות חייבות והמע״מ עליהן, עסקאות אפס ופטורות, מס תשומות על ציוד ועל השאר, והסכום לתשלום או להחזר.',
            'אחריה באה שורה לכל מסמך: סוג הרשומה, מספר העוסק של הצד השני, תאריך, אסמכתה, המע״מ, הסכום לפני מע״מ ומספר ההקצאה. הסכומים מעוגלים לשקל. רשומה שמתחילה ב־X סוגרת את הקובץ.',
          ],
          table: {
            columns: { code: 'סוג', what: 'מה הוא מסמן' },
            rows: [
              { code: 'S', what: 'עסקה עם לקוח מזוהה, רגילה או בשיעור אפס' },
              { code: 'L', what: 'עסקאות עם לקוחות לא מזוהים, למשל ריכוז קופה' },
              { code: 'M', what: 'חשבונית עצמית, בצד העסקאות' },
              { code: 'Y', what: 'יצוא' },
              { code: 'I', what: 'לקוח מהרשות הפלסטינית' },
              { code: 'T', what: 'תשומה רגילה מספק ישראלי' },
              { code: 'K', what: 'קופה קטנה' },
              { code: 'R', what: 'רשימון יבוא' },
              { code: 'P', what: 'ספק מהרשות הפלסטינית' },
              { code: 'H', what: 'מסמך אחר לפי דין, כמו מסמך של בנק' },
              { code: 'C', what: 'חשבונית עצמית, בצד התשומות' },
            ],
          },
        },
      ],
      product: {
        title: 'הקובץ נבנה מהחשבוניות שכבר בספרים',
        points: [
          'כל חשבונית נכנסת לחודש המע״מ שלה, ואפשר להעביר אותה לחודש אחר.',
          'חשבונית שחסרים בה סכום, מטבע או תאריך מופיעה ברשימה לטיפול, והקובץ לא יופק עד שתתוקן.',
          'הסיכומים שבכותרת מוצגים על המסך לפני שמורידים את הקובץ.',
          'מסך אימות משווה את הקובץ שנשמר לכל חודש לספרים של היום, ומראה מה השתנה.',
        ],
        limits:
          'Accounter מפיק את הקובץ. את ההגשה והתשלום עושים אתם או המייצג שלכם, באתר רשות המסים.',
        screen: 'vat-report',
      },
      faq: [
        {
          question: 'מה ההבדל בין דוח מע״מ רגיל לדיווח מפורט?',
          answer: 'הסיכומים זהים. בדיווח המפורט מצורפת לסיכומים רשימת החשבוניות שמהן הם מורכבים.',
        },
        {
          question: 'מה עושים אם אין ספרה או תאריך בחשבונית של ספק?',
          answer:
            'משלימים מהמסמך עצמו או מבקשים מהספק חשבונית מתוקנת. שורה בקובץ צריכה מספר עוסק, תאריך, אסמכתה וסכום.',
        },
        {
          question: 'יש קוד פתוח שמפיק PCN874?',
          answer:
            'כן. החבילה @accounter/pcn874-generator מפיקה ומאמתת את הקובץ, והיא חלק מהמאגר הפתוח של Accounter, ברישיון MIT.',
        },
      ],
      sources: [
        { label: 'רשות המסים: הגשת דיווח מפורט למע״מ', url: SOURCES.detailedVat },
        { label: 'רשות המסים: הודעה מ־28.8.2025 על יחידים', url: SOURCES.detailedVatNotice },
        { label: 'רשות המסים: מבנה קובץ PCN874 (באנגלית)', url: SOURCES.pcnStructure },
      ],
    },
    'uniform-file': {
      heading: 'קובץ במבנה אחיד',
      intro:
        'קובץ במבנה אחיד הוא הנהלת החשבונות שלכם בפורמט שכל תוכנה מפיקה באותה צורה. רשות המסים קוראת אותו בביקורת, ורואה חשבון יכול לקרוא אותו בלי התוכנה שבה נוהלו הספרים.',
      facts: [
        {
          label: 'מי צריך לדעת להפיק',
          value: 'כל תוכנה לניהול מערכת חשבונות ממוחשבת שחייבת ברישום ברשות המסים.',
        },
        { label: 'הקבצים', value: 'INI.TXT עם פרטי ההפקה, ו־BKMVDATA.TXT עם הנתונים.' },
        { label: 'הגרסה', value: 'הוראות להפקת קבצים במבנה אחיד, גרסה 1.31.' },
        { label: 'הבסיס בחוק', value: 'הוראות ניהול פנקסים, נספח ה׳ להוראה 36.' },
      ],
      sections: [
        {
          title: 'מה יש בשני הקבצים',
          paragraphs: [
            'INI.TXT נפתח ברשומה A000: פרטי העסק, התוכנה והתקופה. אחריה באה שורה לכל סוג רשומה, עם מספר הרשומות מהסוג הזה ב־BKMVDATA.TXT.',
            'BKMVDATA.TXT מחזיק את הנתונים עצמם. כל שורה מתחילה בקוד הרשומה שלה. שני הקבצים נשמרים בספרייה OPENFRMT, בתת־ספרייה לפי מספר העוסק, השנה ומועד ההפקה.',
          ],
          table: {
            columns: { code: 'רשומה', what: 'מה היא מכילה' },
            rows: [
              { code: 'A100', what: 'רשומת הפתיחה' },
              { code: 'B100', what: 'תנועה בהנהלת החשבונות' },
              { code: 'B110', what: 'חשבון, עם יתרת הפתיחה שלו' },
              { code: 'C100', what: 'כותרת מסמך, כמו חשבונית' },
              { code: 'D110', what: 'שורה במסמך' },
              { code: 'D120', what: 'פרטי קבלה' },
              { code: 'M100', what: 'פריט במלאי' },
              { code: 'Z900', what: 'רשומת הסיום' },
            ],
          },
        },
        {
          title: 'איך בודקים שהקובץ תקין',
          paragraphs: [
            'לרשות המסים יש סימולטור באתר misim.gov.il. מעלים אליו את שני הקבצים, והוא מחזיר דוח עם השגיאות שמצא.',
            'בדקו גם את התוכן: מאזן הבוחן של אותה תקופה צריך להתאים לסכומים שבקובץ. קובץ יכול להיות תקין במבנה שלו ועדיין לא לכלול הכול.',
          ],
        },
        {
          title: 'מה השתנה ב־2026: שידור הקובץ לרשות',
          paragraphs: [
            'במרץ 2026 פרסמה רשות המסים תוספת להוראות. לפיה, תוכנה שחייבת ברישום תידרש לשדר את הקובץ לרשות מיד אחרי שהופק, דרך שירות API. הדרישה היא מהתוכנה, והיא תנאי לרישום שלה.',
            'אם אתם עובדים עם תוכנת הנהלת חשבונות, שאלו את הספק אם היא כבר משדרת, וממתי.',
          ],
        },
      ],
      product: {
        title: 'החשבונות ופקודות היומן, לכל תקופה שתבחרו',
        points: [
          'בוחרים תאריכים ומורידים את INI.TXT ואת BKMVDATA.TXT.',
          'יתרות הפתיחה מחושבות מהספרים ומסתכמות לאפס.',
          'עם הקבצים מקבלים הערות על מה שכדאי לבדוק, כמו תקופה בלי תנועות או פקודות שלא מתאזנות בתוך התקופה.',
        ],
        limits:
          'הקבצים שמפיק Accounter כוללים חשבונות ופקודות יומן, בלי רשומות של מסמכים ומלאי. הם מורדים למחשב שלכם, ו־Accounter לא משדר אותם לרשות המסים.',
      },
      faq: [
        {
          question: 'איך פותחים קובץ BKMVDATA.TXT?',
          answer:
            'זה קובץ טקסט, אז כל עורך טקסט יפתח אותו. השדות יושבים במקומות קבועים בשורה ולא מופרדים בפסיקים, ולכן קל יותר לקרוא אותו בתוכנה שמכירה את המבנה.',
        },
        {
          question: 'מבנה אחיד הוא תחליף לגיבוי?',
          answer:
            'לא. הוא מכיל את מה שההוראות דורשות, ולא את צילומי המסמכים או את ההגדרות של התוכנה.',
        },
        {
          question: 'יש קוד פתוח שמפיק וקורא קובץ במבנה אחיד?',
          answer:
            'כן. החבילה @accounter/shaam-uniform-format-generator מפיקה, קוראת ומאמתת את שני הקבצים, ברישיון MIT.',
        },
      ],
      sources: [
        {
          label: 'רשות המסים: הוראות להפקת קבצים במבנה אחיד, גרסה 1.31',
          url: SOURCES.uniformInstructions,
        },
        { label: 'רשות המסים: מדריך להפקת הקבצים ולסימולטור', url: SOURCES.uniformGuide },
        { label: 'רשות המסים: שידור הקובץ, מרץ 2026', url: SOURCES.uniformSending },
      ],
    },
    'form-1214': {
      heading: 'הדוח השנתי של חברה: טופס 1214 וטופס 6111',
      intro:
        'טופס 1214 הוא הדוח השנתי שחברה מגישה למס הכנסה. טופס 6111 הוא הנספח שלו: הדוחות הכספיים, שורה אחרי שורה, לפי קודים קבועים.',
      facts: [
        { label: 'מי מגיש 1214', value: 'כל חברה שיש לה תיק במס הכנסה, כולל אגודה שיתופית.' },
        {
          label: 'מי מצרף 6111',
          value: 'מי שמחזור העסקים שלו עולה על 300,000 ₪ בשנה, כולל מע״מ.',
        },
        {
          label: 'עד מתי',
          value: 'רשות המסים מפרסמת מועד לכל שנת מס. לשנת 2025 הוא היה 31.7.2026.',
        },
        { label: 'איך', value: 'באופן מקוון, עם כרטיס חכם, או דרך המייצג.' },
      ],
      sections: [
        {
          title: 'איך מגישים את טופס 1214',
          paragraphs: [
            'ממלאים את הטופס באתר רשות המסים. צריך כרטיס חכם של החברה, או מייצג עם הרשאה: רואה חשבון, יועץ מס או עורך דין.',
            'לפי דף השירות של הרשות, אחרי המילוי המקוון מדפיסים את הדוח, חותמים עליו ומגישים אותו בשני עותקים למשרד השומה.',
          ],
        },
        {
          title: 'שלושת החלקים של טופס 6111',
          paragraphs: [
            'כל סכום בטופס יושב ליד קוד, כך שהדוחות של כל החברות נקראים באותה צורה. לכן ההכנה מתחילה בשיוך: כל חשבון בהנהלת החשבונות צריך קוד אחד.',
          ],
          table: {
            columns: { code: 'חלק', what: 'מה הוא מכיל' },
            rows: [
              { code: '1', what: 'רווח והפסד: ההכנסות וההוצאות של השנה' },
              { code: '2', what: 'התאמה למס: המעבר מהרווח בספרים להכנסה החייבת' },
              { code: '3', what: 'מאזן: הנכסים, ההתחייבויות וההון בסוף השנה' },
            ],
          },
        },
        {
          title: 'מי פטור מטופס 6111',
          paragraphs: [
            'מי שמחזור העסקים שלו לא עולה על הסף. חוץ מזה פטורים מוסדות ציבוריים, בנקים, חברות ביטוח, שותפויות נפט, נאמנויות וחקלאים.',
          ],
        },
      ],
      product: {
        title: 'שני הטפסים מתמלאים מאותם ספרים',
        points: [
          'לכל חשבון יש קוד 6111, משלו או של קוד המיון שלו. הרווח וההפסד והמאזן מחושבים לפי הקודים.',
          'שורות ההתאמה למס שהספרים לא יודעים, אתם ממלאים ביד.',
          'הצורך בטופס 6111 נקבע לפי מחזור השנה, ואפשר לשנות את התשובה.',
          'טופס 1214 נבדק מול כללי הרשות. כל שגיאה מוצגת, והקובץ נוצר רק כשאין שגיאות.',
        ],
        limits:
          'קובץ 1214 נוצר לשנות המס 2024 ו־2025, במבנה שמיועד למייצגים. Accounter לא מגיש את הדוח ולא מחליף את רואה החשבון שמבקר אותו וחותם עליו.',
      },
      faq: [
        {
          question: 'חברה בלי פעילות צריכה להגיש 1214?',
          answer:
            'הדוח מיועד לכל חברה שיש לה תיק במס הכנסה. אם החברה שלכם לא פעילה, בדקו עם המייצג או עם פקיד השומה מה חל עליה.',
        },
        {
          question: 'מה ההבדל בין טופס 1214 לטופס 1301?',
          answer:
            'טופס 1214 הוא הדוח של חברה. טופס 1301 הוא הדוח של יחיד, כולל בעל עסק שאינו חברה.',
        },
        {
          question: 'אפשר להפיק את הקבצים בלי להשתמש ב־Accounter?',
          answer:
            'כן. החבילות @accounter/opcn1214-generator ו־@accounter/shaam6111-generator מקבלות נתונים, מאמתות אותם ומפיקות את הקבצים, ברישיון MIT.',
        },
      ],
      sources: [
        { label: 'רשות המסים: דוח שנתי 2025 לחברות, טופס 1214', url: SOURCES.annualReturn },
        { label: 'רשות המסים: נספח לדוח השנתי, טופס 6111', url: SOURCES.form6111 },
      ],
    },
  },
  en: {
    pcn874: {
      heading: 'PCN874: the detailed VAT report',
      intro:
        'An ordinary Israeli VAT return reports totals. The detailed one adds the invoices behind them, one line each, in a single text file called PCN874.',
      facts: [
        {
          label: 'Who files',
          value: 'Businesses and companies with more than ₪500,000 of sales a year.',
        },
        {
          label: 'When',
          value: 'By the 23rd of the month after the reporting period, with the payment.',
        },
        { label: 'How', value: 'Online, on the Tax Authority’s site.' },
        {
          label: 'What',
          value: 'A text file: a header with the totals, a line per invoice and a closing record.',
        },
      ],
      sections: [
        {
          title: 'Who has to file the detailed report',
          paragraphs: [
            'The threshold came down to ₪500,000 of sales a year. For companies it applies from the report for September 2025.',
            'For sole traders it applies from the report for January 2026. A sole trader may leave out the details of invoices of up to ₪5,000 before VAT, as long as their total is reported. One whose input invoices in 2025 were at least 90% that small may ask the regional VAT office to postpone the duty to 1 January 2027. Companies get neither relief.',
          ],
        },
        {
          title: 'What is in the file',
          paragraphs: [
            'The header starts with the letter O. It carries the VAT number, the month and the totals: taxable sales and the VAT on them, zero-rated and exempt sales, input VAT on equipment and on everything else, and the amount to pay or get back.',
            'Then comes a line per document: its record type, the other side’s VAT number, the date, the reference, the VAT, the amount before VAT and the allocation number. Amounts are rounded to the shekel. A record that starts with X closes the file.',
          ],
          table: {
            columns: { code: 'Type', what: 'What it marks' },
            rows: [
              { code: 'S', what: 'A sale to an identified customer, standard or zero-rated' },
              { code: 'L', what: 'Sales to unidentified customers, such as a day’s till' },
              { code: 'M', what: 'A self-issued invoice, on the sales side' },
              { code: 'Y', what: 'An export' },
              { code: 'I', what: 'A customer from the Palestinian Authority' },
              { code: 'T', what: 'An ordinary purchase from an Israeli supplier' },
              { code: 'K', what: 'Petty cash' },
              { code: 'R', what: 'An import entry' },
              { code: 'P', what: 'A supplier from the Palestinian Authority' },
              { code: 'H', what: 'Another document the law accepts, such as a bank’s' },
              { code: 'C', what: 'A self-issued invoice, on the purchases side' },
            ],
          },
        },
      ],
      product: {
        title: 'The file is built from the invoices already in the books',
        points: [
          'Every invoice counts in its own VAT month, and you can move it to another.',
          'An invoice with no amount, currency or date is listed for you to fix, and there is no file until it is.',
          'The header’s totals are on the screen before you download the file.',
          'A validation screen compares the file saved for each month with the books today and shows what changed.',
        ],
        limits:
          'Accounter produces the file. You or your representative file it and pay, on the Tax Authority’s site.',
        screen: 'vat-report',
      },
      faq: [
        {
          question: 'How is the detailed report different from an ordinary VAT return?',
          answer:
            'The totals are the same. The detailed report comes with the list of invoices that add up to them.',
        },
        {
          question: 'What if a supplier’s invoice is missing a number or a date?',
          answer:
            'Complete it from the document itself, or ask the supplier for a corrected invoice. A line in the file needs a VAT number, a date, a reference and an amount.',
        },
        {
          question: 'Is there open-source code that generates PCN874?',
          answer:
            'Yes. The package @accounter/pcn874-generator generates and validates the file. It is part of Accounter’s public repository, under the MIT licence.',
        },
      ],
      sources: [
        {
          label: 'Tax Authority: filing the detailed VAT report (Hebrew)',
          url: SOURCES.detailedVat,
        },
        {
          label: 'Tax Authority: notice of 28 August 2025 on sole traders (Hebrew)',
          url: SOURCES.detailedVatNotice,
        },
        { label: 'Tax Authority: the structure of the PCN874 file', url: SOURCES.pcnStructure },
      ],
    },
    'uniform-file': {
      heading: 'The uniform file (קובץ במבנה אחיד)',
      intro:
        'The uniform file is a set of books in a format that every Israeli accounting program writes the same way. The Tax Authority reads it in an audit, and an accountant can read it without the program the books were kept in.',
      facts: [
        {
          label: 'Who must produce it',
          value: 'Every computerised bookkeeping program that has to be registered in Israel.',
        },
        {
          label: 'The files',
          value: 'INI.TXT, about the export, and BKMVDATA.TXT, with the data.',
        },
        { label: 'The version', value: 'The Tax Authority’s instructions, version 1.31.' },
        {
          label: 'The rule',
          value: 'The income tax bookkeeping rules, appendix ה׳ to section 36.',
        },
      ],
      sections: [
        {
          title: 'What the two files hold',
          paragraphs: [
            'INI.TXT opens with record A000: the business, the program and the period. After it comes a line per record type, with how many of that type are in BKMVDATA.TXT.',
            'BKMVDATA.TXT holds the data itself. Each line starts with the code of its record. Both files are saved in a folder called OPENFRMT, in a subfolder named by the VAT number, the year and the time of the export.',
          ],
          table: {
            columns: { code: 'Record', what: 'What it holds' },
            rows: [
              { code: 'A100', what: 'The opening record' },
              { code: 'B100', what: 'A ledger entry' },
              { code: 'B110', what: 'An account, with its opening balance' },
              { code: 'C100', what: 'The head of a document, such as an invoice' },
              { code: 'D110', what: 'A line of a document' },
              { code: 'D120', what: 'The details of a receipt' },
              { code: 'M100', what: 'A stock item' },
              { code: 'Z900', what: 'The closing record' },
            ],
          },
        },
        {
          title: 'How to check the files',
          paragraphs: [
            'The Tax Authority has a simulator at misim.gov.il. Upload both files and it reports the errors it finds.',
            'Check what is in them too: the trial balance of the same period should agree with the amounts in the file. A file can have the right structure and still leave something out.',
          ],
        },
        {
          title: 'What changed in 2026: sending the file',
          paragraphs: [
            'In March 2026 the Tax Authority published an addition to the instructions. A program that has to be registered will have to send the file to the authority as soon as it is produced, through an API. The demand is on the program, and its registration depends on it.',
            'If you use accounting software, ask its maker whether it sends the file already, and from when.',
          ],
        },
      ],
      product: {
        title: 'The accounts and ledger entries, for any period you pick',
        points: [
          'Choose the dates and download INI.TXT and BKMVDATA.TXT.',
          'Opening balances are worked out from the books and add up to zero.',
          'With the files come notes on what to check, such as a period with no entries or entries that do not balance inside it.',
        ],
        limits:
          'The files Accounter produces hold accounts and ledger entries, without document and stock records. They are downloaded to your computer; Accounter does not send them to the Tax Authority.',
      },
      faq: [
        {
          question: 'How do I open BKMVDATA.TXT?',
          answer:
            'It is a text file, so any text editor opens it. Fields sit at fixed positions in the line, with no commas between them, so a program that knows the structure is easier to read it in.',
        },
        {
          question: 'Is the uniform file a backup?',
          answer:
            'No. It holds what the instructions ask for, not the images of your documents or your program’s settings.',
        },
        {
          question: 'Is there open-source code that writes and reads the uniform file?',
          answer:
            'Yes. The package @accounter/shaam-uniform-format-generator generates, parses and validates both files, under the MIT licence.',
        },
      ],
      sources: [
        {
          label: 'Tax Authority: instructions for uniform files, version 1.31 (Hebrew)',
          url: SOURCES.uniformInstructions,
        },
        {
          label: 'Tax Authority: guide to the files and the simulator (Hebrew)',
          url: SOURCES.uniformGuide,
        },
        {
          label: 'Tax Authority: sending the file, March 2026 (Hebrew)',
          url: SOURCES.uniformSending,
        },
      ],
    },
    'form-1214': {
      heading: 'A company’s annual return: forms 1214 and 6111',
      intro:
        'Form 1214 is the annual income tax return of an Israeli company. Form 6111 is its appendix: the financial statements, line by line, under fixed codes.',
      facts: [
        {
          label: 'Who files 1214',
          value: 'Every company with an income tax file, cooperative societies included.',
        },
        {
          label: 'Who attaches 6111',
          value: 'A business with a turnover above ₪300,000 a year, VAT included.',
        },
        {
          label: 'When',
          value:
            'The Tax Authority publishes a date for each tax year. For 2025 it was 31 July 2026.',
        },
        { label: 'How', value: 'Online, with a smart card, or through a representative.' },
      ],
      sections: [
        {
          title: 'How form 1214 is filed',
          paragraphs: [
            'The form is filled in on the Tax Authority’s site. That takes the company’s smart card, or a representative with a power of attorney: an accountant, a tax adviser or a lawyer.',
            'According to the authority’s service page, the return is then printed, signed and handed to the assessing office in two copies.',
          ],
        },
        {
          title: 'The three parts of form 6111',
          paragraphs: [
            'Every amount on the form sits next to a code, so that every company’s statements read the same way. Preparing it therefore starts with a mapping: each account in the books needs one code.',
          ],
          table: {
            columns: { code: 'Part', what: 'What it holds' },
            rows: [
              { code: '1', what: 'Profit and loss: the year’s income and expenses' },
              { code: '2', what: 'Tax adjustment: from the profit in the books to taxable income' },
              { code: '3', what: 'Balance sheet: assets, liabilities and equity at year end' },
            ],
          },
        },
        {
          title: 'Who does not need form 6111',
          paragraphs: [
            'A business whose turnover is not above the threshold. Public institutions, banks, insurance companies, oil partnerships, trusts and farmers are exempt as well.',
          ],
        },
      ],
      product: {
        title: 'Both forms are filled in from the same books',
        points: [
          'Every account has a 6111 code, its own or its sort code’s. Profit and loss and the balance sheet are added up by code.',
          'Tax adjustment lines that the books cannot know, you fill in by hand.',
          'Whether form 6111 is needed is worked out from the year’s turnover, and you can change the answer.',
          'Form 1214 is checked against the authority’s rules. Every error is shown, and there is a file only when none is left.',
        ],
        limits:
          'The 1214 file is produced for tax years 2024 and 2025, in the structure meant for representatives. Accounter does not file the return, and does not replace the accountant who audits and signs it.',
      },
      faq: [
        {
          question: 'Does a company with no activity file form 1214?',
          answer:
            'The return is for every company with an income tax file. If yours is not active, ask your representative or the assessing officer what applies to it.',
        },
        {
          question: 'How is form 1214 different from form 1301?',
          answer:
            'Form 1214 is a company’s return. Form 1301 is an individual’s, including the owner of a business that is not a company.',
        },
        {
          question: 'Can I produce the files without using Accounter?',
          answer:
            'Yes. The packages @accounter/opcn1214-generator and @accounter/shaam6111-generator take data, validate it and write the files, under the MIT licence.',
        },
      ],
      sources: [
        {
          label: 'Tax Authority: annual return 2025 for companies, form 1214 (Hebrew)',
          url: SOURCES.annualReturn,
        },
        {
          label: 'Tax Authority: form 6111, appendix to the annual return (Hebrew)',
          url: SOURCES.form6111,
        },
      ],
    },
  },
};
