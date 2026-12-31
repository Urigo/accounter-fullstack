/**
 * What a search engine or a link preview reads about the landing page, per language.
 *
 * This module imports only the addresses, on purpose: the page reads it in the browser, and
 * `landing-head.ts` (a Vite plugin, in Node) writes it into the HTML that is served before any
 * script runs. A crawler that does not run scripts, and every link preview, sees only that HTML.
 */

import type { LandingLang, TopicId } from './public-pages.js';

export * from './public-pages.js';

/** The address the production site is served from, with no trailing slash. */
export const SITE_URL = 'https://www.accounter.tax';

export type TopicSeo = {
  /** What a link to the page says. */
  label: string;
  title: string;
  /** Up to about 160 characters, as for the landing page. */
  description: string;
};

export const TOPIC_SEO: Record<LandingLang, Record<TopicId, TopicSeo>> = {
  he: {
    pcn874: {
      label: 'קובץ PCN874',
      title: 'קובץ PCN874: מי חייב בדיווח מפורט למע״מ ומה יש בקובץ | Accounter',
      description:
        'מי חייב בדיווח מפורט למע״מ, עד מתי מגישים, מה כתוב בקובץ PCN874 ומה פירוש סוגי הרשומות S, L, T, K, R ו־H. ואיך Accounter מפיק את הקובץ מהספרים.',
    },
    'uniform-file': {
      label: 'קובץ במבנה אחיד',
      title: 'קובץ במבנה אחיד: INI.TXT ו־BKMVDATA.TXT לפי הוראה 1.31 | Accounter',
      description:
        'מה זה קובץ במבנה אחיד, מה יש ב־INI.TXT וב־BKMVDATA.TXT, איך בודקים את הקבצים בסימולטור של רשות המסים, ומה השתנה ב־2026 בשידור הקובץ.',
    },
    'form-1214': {
      label: 'טופס 1214 ו־6111',
      title: 'טופס 1214 וטופס 6111: הדוח השנתי של חברה | Accounter',
      description:
        'מי מגיש את טופס 1214, מי חייב לצרף טופס 6111, מה יש בשלושת חלקיו ואיך מגישים. ואיך Accounter ממלא את שניהם מתוך הנהלת החשבונות של החברה.',
    },
  },
  en: {
    pcn874: {
      label: 'PCN874 file',
      title: 'PCN874: Israel’s detailed VAT report, explained | Accounter',
      description:
        'Who files the detailed VAT report in Israel, when it is due, what the PCN874 file holds and what its record types mean. And how Accounter builds it from the books.',
    },
    'uniform-file': {
      label: 'Uniform file',
      title: 'Israel’s uniform file: INI.TXT and BKMVDATA.TXT | Accounter',
      description:
        'What the Israeli uniform file (mivne achid) is, what INI.TXT and BKMVDATA.TXT hold, how to check them, and what changed in 2026 about sending them.',
    },
    'form-1214': {
      label: 'Forms 1214 and 6111',
      title: 'Forms 1214 and 6111: an Israeli company’s annual return | Accounter',
      description:
        'Who files form 1214, which companies must attach form 6111, what its three parts are and how both are filed. And how Accounter fills them in from the books.',
    },
  },
};

export type FaqEntry = { question: string; answer: string };

export type LandingSeo = {
  dir: 'ltr' | 'rtl';
  /** As Open Graph names it: `he_IL`, `en_US`. */
  locale: string;
  title: string;
  /** Up to about 160 characters: a search result shows no more of it. */
  description: string;
  /** Path of the link-preview image, 1200 by 630. */
  image: string;
  imageAlt: string;
  /** Shown on the page and given to search engines as structured data, so they cannot drift. */
  faq: FaqEntry[];
};

export const LANDING_SEO: Record<LandingLang, LandingSeo> = {
  he: {
    dir: 'rtl',
    locale: 'he_IL',
    title: 'Accounter: תוכנת הנהלת חשבונות בקוד פתוח לחברות בישראל',
    description:
      'Accounter קורא כל יום את הבנקים, כרטיסי האשראי והמייל, מצליב כל תנועה לחשבונית שלה וכותב את פקודות היומן. מע״מ, שכר והדוחות השנתיים יוצאים מאותם ספרים.',
    image: '/og-he.png',
    imageAlt: 'Accounter: תוכנת הנהלת חשבונות שעושה את העבודה בעצמה',
    faq: [
      {
        question: 'אפשר פשוט להירשם?',
        answer:
          'אפשר ליצור משתמש, אבל משתמש לבדו לא פותח סביבת עבודה. סביבת עבודה נפתחת על ידינו, או בהזמנה מחברה שכבר עובדת עם Accounter. כדי לבקש אחת, צרו משתמש ושלחו את הבקשה מהמסך שאליו תגיעו, ״אין עדיין סביבת עבודה״. אחרי שנאשר אותה, ההזמנה תופיע באותו מסך.',
      },
      {
        question: 'למי Accounter מתאים?',
        answer:
          'לחברות ישראליות ולמי שמנהל את הספרים שלהן: הבעלים, מנהלת החשבונות, רואה החשבון והעובדים. המערכת מפיקה את הדיווחים שחברה צריכה: מע״מ תקופתי (PCN874), הדוח השנתי (1214) עם קידוד 6111, קובץ אחיד וטופסי השכר.',
      },
      {
        question: 'רואה החשבון שלי מקבל גישה?',
        answer:
          'כן. בעלי החברה מזמינים אנשים לפי כתובת מייל ונותנים לכל אחד תפקיד: בעלים, רואה חשבון או עובד. רואה החשבון מאשר תנועות ונועל את היומן, ועובד רואה את תלושי השכר והטפסים השנתיים שלו.',
      },
      {
        question: 'אילו בנקים וכרטיסים נקראים?',
        answer:
          'בנק הפועלים, בנק לאומי, דיסקונט, אוצר החייל ו־Payoneer; ישראכרט, אמריקן אקספרס, כאל, מקס ולאומי קארד. מסמכים מגיעים במייל, לתיבה שכל חברה מקבלת, או מ־Google Drive.',
      },
      {
        question: 'סוכן AI יכול להעביר כסף?',
        answer:
          'לא. סוכן קורא ומשנה את הספרים דרך ה־API, בגבולות שהשרת קובע. תשלומים יוצאים דרך הבנק שלכם, ועל כל אחד מהם חותם אדם.',
      },
      {
        question: 'אפשר להריץ את Accounter על שרתים שלי?',
        answer: 'כן. כל המערכת נמצאת במאגר הקוד הפתוח, ברישיון MIT, יחד עם ההוראות להרצה מקומית.',
      },
    ],
  },
  en: {
    dir: 'ltr',
    locale: 'en_US',
    title: 'Accounter: open-source accounting software for Israeli companies',
    description:
      'Accounter reads your banks, cards and email every day, matches each transaction to its invoice and writes the ledger. Israeli VAT, payroll and tax forms included.',
    image: '/og-en.png',
    imageAlt: 'Accounter: accounting software that does the bookkeeping',
    faq: [
      {
        question: 'Can I sign up on my own?',
        answer:
          'You can create a login, but a login alone does not open a workspace. A workspace is opened by us, or by an invitation from a company that already uses Accounter. To ask for one, create a login, then send the request from the screen you land on, “No workspace yet”. Once we approve it, your invitation appears on that same screen.',
      },
      {
        question: 'Who is Accounter for?',
        answer:
          'Israeli companies and the people who keep their books: the owner, the bookkeeper, the accountant and the employees. It produces the filings a company needs: periodic VAT (PCN874), the annual return (1214) with its 6111 codes, the uniform file and the payroll forms.',
      },
      {
        question: 'Does my accountant get access?',
        answer:
          'Yes. The owner of the company invites people by their email address and gives each one a role: owner, accountant or employee. An accountant approves charges and locks the ledger; an employee sees their own payslips and annual statements.',
      },
      {
        question: 'Which banks and cards does it read?',
        answer:
          'Bank Hapoalim, Bank Leumi, Discount, Otsar HaHayal and Payoneer; Isracard, American Express, CAL, Max and Leumi Card. Documents arrive by email, at an inbox each company gets, or from Google Drive.',
      },
      {
        question: 'Can an AI agent move money?',
        answer:
          'No. An agent reads and changes the books through the API, inside the limits the server sets. Payments leave through your bank, and a person signs each one.',
      },
      {
        question: 'Can I run Accounter on my own servers?',
        answer:
          'Yes. The whole system is in the public repository under the MIT licence, with the instructions for running it locally.',
      },
    ],
  },
};
