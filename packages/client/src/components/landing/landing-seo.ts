/**
 * What a search engine or a link preview reads about the landing page, per language.
 *
 * This module imports nothing, on purpose: the page reads it in the browser, and `landing-head.ts`
 * (a Vite plugin, in Node) writes it into the HTML that is served before any script runs. A crawler
 * that does not run scripts, and every link preview, sees only that HTML.
 *
 * The two languages have an address each: Hebrew at `/`, English at `/en`.
 */

export type LandingLang = 'en' | 'he';

/** The address the production site is served from, with no trailing slash. */
export const SITE_URL = 'https://www.accounter.tax';

/** The path of each language's page. */
export const LANDING_PATHS: Record<LandingLang, string> = { he: '/', en: '/en' };

/** The page's language, from the path it was opened at. */
export function landingLangOfPath(pathname: string): LandingLang | null {
  const path = pathname.replace(/\/+$/, '') || '/';
  if (path === LANDING_PATHS.he) {
    return 'he';
  }
  return path === LANDING_PATHS.en ? 'en' : null;
}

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
