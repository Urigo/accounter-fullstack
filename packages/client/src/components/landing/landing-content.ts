import type { ScreenName } from './landing-screens.js';
import type { LandingLang, TopicId } from './landing-seo.js';

/**
 * Copy for the public landing page, kept out of the JSX so wording can be edited
 * without touching layout. Nothing here is fetched — the page is static by design.
 *
 * The page is bilingual: every visitor-facing string lives twice, under
 * `CONTENT.he` and `CONTENT.en`. Components read the active copy through
 * `useLandingContent()` and never hardcode prose. What search engines read (the
 * title, the description, the questions and answers) is in `landing-seo.ts`.
 *
 * Every claim here is about something on `main`, apart from the roadmap section,
 * whose items say whether they are being built or only planned. The figures in the
 * example panels (a charge, a payslip, a conversation) are invented, and each
 * panel says so. The screenshots are of the app itself, holding the books of a demo
 * company that is invented too (`landing-screens.ts`), and each says that.
 */

export type { LandingLang } from './landing-seo.js';

export const GITHUB_URL = 'https://github.com/Urigo/accounter-fullstack';

export const ROADMAP_URL = `${GITHUB_URL}/issues`;

export const MCP_URL = 'https://mcp.accounter.tax';

export type LandingSection = {
  id: string;
  label: string;
};

export type SectionHeadingContent = {
  title: string;
  description?: string;
};

export type TitledText = {
  title: string;
  description: string;
};

export type ComplianceRow = {
  /** The form or file as the Tax Authority names it. Set left to right, in mono. */
  code: string;
  title: string;
  description: string;
  /** The page about it, when it has one. */
  topic?: TopicId;
};

export type LedgerRow = { side: 'debit' | 'credit'; account: string; amount: string };

export type RoadmapStatus = 'building' | 'planned';

export type RoadmapItem = TitledText & { status: RoadmapStatus };

/** Who is speaking in the agent transcript. `tool` lines are calls, set in mono. */
export type TranscriptLine = { who: 'you' | 'agent' | 'tool'; text: string };

export type LandingContent = {
  dir: 'ltr' | 'rtl';
  /** Under every invented panel, so none of them reads as a customer's data. */
  exampleNote: string;
  /** Under every screenshot: it is the app, and the books in it are a demo company's. */
  screenNote: string;
  /**
   * The screenshots. `alt` says what the picture shows to a reader who cannot see it, with the
   * figures that are in it (`company.test.ts` on the server holds the demo data to them);
   * `caption` is the line under the picture.
   */
  screens: Record<ScreenName, { alt: string; caption: string }>;
  nav: {
    sections: LandingSection[];
    login: string;
    requestAccess: string;
    /** The link to the other language's page, named in that language. */
    otherLanguage: string;
    themeToDark: string;
    themeToLight: string;
  };
  hero: {
    title: string;
    subtitle: string;
    requestAccess: string;
    seeHow: string;
    /** Who can sign in today, next to the buttons: the question visitors arrive with. */
    accessNote: string;
    login: string;
  };
  /** One charge with its three parts, the way the app keeps it. */
  example: {
    caption: string;
    counterparty: string;
    date: string;
    status: string;
    transaction: { label: string; source: string; amount: string };
    document: { label: string; source: string; amount: string };
    ledger: { label: string; debit: string; credit: string; rows: LedgerRow[] };
    vat: string;
  };
  how: {
    heading: SectionHeadingContent;
    stages: { label: string; caption: string }[];
    /** Rendered under the stages: the whole thing runs live, not in batches. */
    note: string;
  };
  compliance: {
    heading: SectionHeadingContent;
    columns: { code: string; what: string };
    rows: ComplianceRow[];
  };
  payroll: {
    heading: SectionHeadingContent;
    points: TitledText[];
    /** An invented payslip, to show what a run produces. */
    slip: {
      title: string;
      period: string;
      rows: { label: string; value: string }[];
      net: { label: string; value: string };
      filesTitle: string;
      files: string[];
    };
  };
  features: {
    heading: SectionHeadingContent;
    items: TitledText[];
  };
  roles: {
    heading: SectionHeadingContent;
    items: TitledText[];
  };
  agents: {
    heading: SectionHeadingContent;
    toolsTitle: string;
    tools: { name: string; description: string }[];
    guardsTitle: string;
    guards: string[];
    connectBefore: string;
    connectAfter: string;
    transcriptTitle: string;
    transcript: TranscriptLine[];
    speakers: { you: string; agent: string };
  };
  integrations: {
    heading: SectionHeadingContent;
    groups: { title: string; items: string[] }[];
  };
  openSource: {
    heading: SectionHeadingContent;
    /** `id` picks what the row shows beside its text: the repository, brand marks or packages. */
    items: (TitledText & { id: 'repo' | 'api' | 'agents' | 'packages' })[];
  };
  roadmap: {
    heading: SectionHeadingContent;
    statusLabels: Record<RoadmapStatus, string>;
    items: RoadmapItem[];
    follow: string;
  };
  /** The three ways in. Every button that says "request access" leads here. */
  access: {
    heading: SectionHeadingContent;
    company: TitledText & {
      steps: string[];
      /** Opens the sign-up form: the request itself is sent after signing in. */
      action: string;
      /** Before the address, for a visitor who would rather write than create a login first. */
      orWrite: string;
      copy: string;
      copied: string;
    };
    invited: TitledText & { action: string };
    selfHost: TitledText & { action: string };
  };
  faq: {
    heading: SectionHeadingContent;
  };
  footer: {
    tagline: string;
    /** Short lead-in rendered next to The Guild's logo. */
    maintainedBy: string;
  };
};

/** Published generator packages: names are identifiers, the same in both languages. */
export const NPM_PACKAGES: string[] = [
  '@accounter/pcn874-generator',
  '@accounter/shaam6111-generator',
  '@accounter/shaam-uniform-format-generator',
  '@accounter/opcn1214-generator',
  '@accounter/masav-generator',
  '@accounter/israeli-payroll',
];

const EN: LandingContent = {
  dir: 'ltr',
  exampleNote: 'An example. The figures are invented.',
  screenNote:
    'A screen of the app, with the books of a demo company. Every name and figure is invented.',
  screens: {
    charges: {
      alt: 'The All Charges screen of Accounter with one charge open: a bank debit of 472 shekels to Shaked Office Supplies, the tax invoice it paid, and the two ledger records written from them, with 400 of office expenses and 72 of input VAT.',
      caption:
        'One charge in the app: the bank transaction, the invoice, and the ledger records written from the two.',
    },
    'vat-report': {
      alt: 'The monthly VAT report for November 2026, marked ready to file: taxable sales of 64,500 shekels, 11,610 of VAT on them, 2,239 of input VAT and 9,371 to pay, the amount that was paid, next to the button that generates the PCN874 file.',
      caption: 'The VAT report of a month, ready to file.',
    },
    payroll: {
      alt: 'The payroll run of November 2026, finalized, for four employees: gross pay of 72,100 shekels, 53,615 net to pay and an employer cost of 90,814, a row of deductions for each employee, and the totals of Form 102 and of the pension and study funds.',
      caption: 'A month of payroll, from gross pay to Form 102.',
    },
    business: {
      alt: 'The page of a customer, Galil Freight Systems, open on its charges: a monthly retainer of 56,640 shekels with VAT for each month of 2026, each with its payment, its invoice and its ledger records.',
      caption: 'A customer’s page: every charge with them, month by month.',
    },
  },
  nav: {
    sections: [
      { id: 'how-it-works', label: 'How it works' },
      { id: 'compliance', label: 'Tax forms' },
      { id: 'payroll', label: 'Payroll' },
      { id: 'agents', label: 'AI agents' },
      { id: 'open-source', label: 'Open source' },
      { id: 'faq', label: 'Questions' },
    ],
    login: 'Log in',
    requestAccess: 'Request access',
    otherLanguage: 'עברית',
    themeToDark: 'Switch to the dark theme',
    themeToLight: 'Switch to the light theme',
  },
  hero: {
    title: 'Accounting software that does the bookkeeping.',
    subtitle:
      'Accounter reads your banks, cards and email every day, matches each transaction to its invoice and writes the ledger entries. VAT, payroll, the annual forms and your reports come out of the same books. It is open source, and built for Israeli companies.',
    requestAccess: 'Request access',
    seeHow: 'How it works',
    accessNote:
      'To get in, create a login and request a workspace for your company. Already have a login?',
    login: 'Log in',
  },
  example: {
    caption: 'One charge, as Accounter keeps it',
    counterparty: 'Shaked Office Supplies Ltd.',
    date: '12 Nov 2026',
    status: 'Matched',
    transaction: { label: 'Bank', source: 'Bank Hapoalim, direct debit', amount: '−472.00' },
    document: { label: 'Invoice', source: 'Tax invoice 2291, read from email', amount: '472.00' },
    ledger: {
      label: 'Ledger',
      debit: 'Debit',
      credit: 'Credit',
      rows: [
        { side: 'debit', account: 'Office expenses', amount: '400.00' },
        { side: 'debit', account: 'Input VAT', amount: '72.00' },
        { side: 'credit', account: 'Bank Hapoalim', amount: '472.00' },
      ],
    },
    vat: 'Counted in the VAT report for November',
  },
  how: {
    heading: {
      title: 'From the bank to the tax file, with nothing typed in between',
      description:
        'Two kinds of raw input become ledger records. The ledger becomes the files you file and the reports you read.',
    },
    stages: [
      { label: 'Transactions', caption: 'banks · cards · crypto · securities · deposits' },
      { label: 'Documents', caption: 'invoices · receipts · email · Drive' },
      { label: 'Ledger', caption: 'matched, generated and validated' },
      { label: 'Tax files', caption: 'VAT · PCN874 · 6111 · 1214 · uniform' },
      { label: 'Reports', caption: 'P&L · balance · annual audit' },
    ],
    note: 'Every stage updates when new data arrives, not once a month.',
  },
  compliance: {
    heading: {
      title: 'The forms and files the Tax Authority asks for',
      description:
        'Each of these comes out of your own books, in the format the authority specifies.',
    },
    columns: { code: 'Form or file', what: 'What Accounter does' },
    rows: [
      {
        code: 'PCN874',
        title: 'Periodic VAT file',
        description: 'Built from the month as it stands, validated, then locked.',
        topic: 'pcn874',
      },
      {
        code: '6111',
        title: 'Annual financial report codes',
        description: 'Generated, parsed and validated, with correct Hebrew encoding.',
        topic: 'form-1214',
      },
      {
        code: 'קובץ אחיד',
        title: 'Uniform format',
        description: 'INI.TXT and BKMVDATA.TXT to SHAAM specification 1.31.',
        topic: 'uniform-file',
      },
      {
        code: '1214',
        title: 'Annual corporate tax return',
        description: 'An editor for the form, and the file the authority takes.',
        topic: 'form-1214',
      },
      {
        code: '973 · 901א',
        title: 'Tax-incentive forms',
        description: 'For preferred and technological enterprises, from your incentive regimes.',
      },
      {
        code: '1342',
        title: 'Depreciation schedule',
        description: 'Across years, to print or as a spreadsheet.',
      },
      {
        code: '102 · 126',
        title: 'Employer withholding reports',
        description: 'Monthly and annual, from the payroll runs.',
      },
      {
        code: '101 · 106',
        title: 'Employee forms',
        description: 'The employee card and the annual statement, as PDFs.',
      },
      {
        code: 'מס״ב',
        title: 'MASAV credit transfers',
        description: 'The file your bank takes for salaries and suppliers.',
      },
      {
        code: 'מספרי הקצאה',
        title: 'Allocation numbers',
        description: 'Tracked on every document that needs one.',
      },
      {
        code: 'Ruling',
        title: 'Tax-ruling compliance',
        description: 'A report for a business that operates under a tax ruling.',
      },
    ],
  },
  payroll: {
    heading: {
      title: 'Payroll runs inside the same books',
      description:
        'The monthly run, the payslips, the forms and the bank transfer file all start from the ledger they end up in.',
    },
    points: [
      {
        title: 'A monthly run',
        description:
          'Workers, salary terms, pension funds, reserve duty pay and expenses refunded with the salary.',
      },
      {
        title: 'The forms come with it',
        description: 'Payslips and Forms 101, 102, 106 and 126 as PDFs, from the same run.',
      },
      {
        title: 'Paid from a MASAV file',
        description:
          'The bank credit-transfer file is generated for you. A person still signs every payment.',
      },
      {
        title: 'It closes itself',
        description:
          'When the salaries leave the bank, the salary charges are filled in and checked against the run.',
      },
    ],
    slip: {
      title: 'Payslip',
      period: 'November 2026',
      rows: [
        { label: 'Gross salary', value: '24,000' },
        { label: 'Income tax', value: '−3,410' },
        { label: 'National Insurance and health', value: '−1,720' },
        { label: 'Pension, employee share', value: '−1,440' },
      ],
      net: { label: 'Net to bank', value: '₪17,430' },
      filesTitle: 'Generated with this run',
      files: ['Payslip PDF', 'Form 102', 'MASAV file', 'Pension report'],
    },
  },
  features: {
    heading: {
      title: 'The rest of what a company’s books need',
      description: 'The daily work and the year-end filing happen against the same data.',
    },
    items: [
      {
        title: 'One view of every charge',
        description:
          'Transaction, document and ledger records tied together, in a list that loads as you scroll.',
      },
      {
        title: 'Matching',
        description:
          'Documents and transactions find each other. Anything uncertain is flagged for review.',
      },
      {
        title: 'One-click clean-ups',
        description:
          'Bank fees merged into their transfers and invoices into the payments that name them, as suggestions you approve.',
      },
      {
        title: 'Discussions on anything',
        description:
          'Open an issue on a charge, a document or a transaction. Mention a colleague, resolve it, filter by what is open.',
      },
      {
        title: 'Annual audit, step by step',
        description:
          'A guided year-end: company setup, validations, working templates, then locked final ones.',
      },
      {
        title: 'Reports with a history',
        description:
          'Build a report, save it as a template, snapshot it, and see exactly what changed since the accountant approved it.',
      },
      {
        title: 'Securities',
        description:
          'Holdings, FIFO capital gains, year-end fair value and the semi-annual securities tax report.',
      },
      {
        title: 'Deposits and depreciation',
        description:
          'Bank deposits with their tax events on a timeline. Assets with disposals and foreign-currency cost.',
      },
      {
        title: 'Monthly VAT',
        description:
          'The PCN874 file assembles itself as documents arrive. Fix what is flagged, validate and lock.',
      },
      {
        title: 'Foreign currency and crypto',
        description:
          'Official and bank rates side by side, year-end revaluation and CPI linkage from the statistics bureau.',
      },
      {
        title: 'Customers and suppliers',
        description:
          'Contracts, recurring billing and Green Invoice issuing, with allocation numbers handled for you.',
      },
      {
        title: 'Several businesses',
        description: 'More than one business in a workspace, each with its own ledger and filings.',
      },
    ],
  },
  roles: {
    heading: {
      title: 'Everyone works on the same ledger',
      description: 'Whether you are four people, forty or one.',
    },
    items: [
      {
        title: 'Bookkeeper',
        description:
          'Reviews a short queue of exceptions. Everything else is already matched, categorised and posted.',
      },
      {
        title: 'Accountant',
        description:
          'Approves charges, locks the ledger, closes VAT each month and walks the annual audit step by step.',
      },
      {
        title: 'CFO',
        description:
          'Live balances in every account and currency, P&L and reports built from real ledger data.',
      },
      {
        title: 'CEO',
        description:
          'Opens the app, sees numbers that are true today, and makes the few decisions that need a person.',
      },
      {
        title: 'Employee',
        description: 'Signs in to their own page for payslips and annual statements.',
      },
      {
        title: 'AI agent',
        description:
          'Reads and changes the books through the same API as the app, inside the limits the server sets.',
      },
    ],
  },
  agents: {
    heading: {
      title: 'An API that an AI agent can use safely',
      description:
        'Claude and other assistants work through the same GraphQL API as the app. What you can do, they can learn to do, inside the limits the server sets.',
    },
    toolsTitle: 'Four tools, the whole system',
    tools: [
      { name: 'search', description: 'finds the part of the schema a task needs' },
      { name: 'query', description: 'reads, counts and totals' },
      { name: 'mutate', description: 'changes data, when the server allows it' },
      { name: 'feedback', description: 'tells us what was missing' },
    ],
    guardsTitle: 'What keeps the books safe',
    guards: [
      'Signed in as you, and limited to the businesses you belong to.',
      'A change is closed to agents until its field is marked for them.',
      'Any change can be run dry first, to see the result with nothing saved.',
      'A delete or a merge returns a preview and waits for you to confirm.',
    ],
    connectBefore: 'Connect it at ',
    connectAfter: ' once you have a workspace.',
    transcriptTitle: 'An example conversation',
    speakers: { you: 'You', agent: 'Agent' },
    transcript: [
      { who: 'you', text: 'Which clients still owe us for last quarter?' },
      { who: 'tool', text: 'search  "open invoices by client"' },
      { who: 'tool', text: 'query   documents { … }  reduce: sum by client' },
      { who: 'agent', text: 'Three clients, ₪84,200 in total. The largest is 41 days late.' },
      { who: 'you', text: 'Merge the two duplicate AWS charges from March.' },
      { who: 'tool', text: 'mutate  mergeCharges  →  preview, needs confirm' },
      { who: 'agent', text: 'This merges 2 charges and cannot be undone. Shall I confirm?' },
    ],
  },
  integrations: {
    heading: {
      title: 'Your data arrives on its own',
      description: 'What can be read directly is read directly. The rest you forward by email.',
    },
    groups: [
      {
        title: 'Banks',
        items: ['Bank Hapoalim', 'Bank Leumi', 'Discount', 'Otsar HaHayal', 'Payoneer'],
      },
      {
        title: 'Cards',
        items: ['Isracard', 'American Express', 'CAL', 'Max', 'Leumi Card'],
      },
      {
        title: 'Crypto and securities',
        items: ['Kraken', 'Etherscan', 'Etana', 'CoinMarketCap prices', 'Security prices'],
      },
      {
        title: 'Invoicing and people',
        items: ['Green Invoice, two-way', 'Deel', 'Stripe receipts', 'MASAV'],
      },
      {
        title: 'Documents',
        items: ['An inbox per business', 'Google Drive', 'AI document reading'],
      },
      {
        title: 'Rates and registries',
        items: ['Bank of Israel rates', 'CBS consumer price index', 'Corporations Authority'],
      },
      {
        title: 'AI and API',
        items: ['Claude', 'Any MCP client', 'GraphQL API'],
      },
    ],
  },
  openSource: {
    heading: {
      title: 'Open source, all of it',
      description:
        'Your books should outlive any vendor. Run Accounter yourself, read every line, extend it, or let us run it for you.',
    },
    items: [
      {
        id: 'repo',
        title: 'The whole system is public',
        description:
          'The ledger engine, the bank scrapers, the report generators and the interface, under the MIT licence.',
      },
      {
        id: 'api',
        title: 'An API over everything',
        description:
          'A GraphQL API over everything you see. Build your own views, automations and integrations.',
      },
      {
        id: 'agents',
        title: 'Built for agents',
        description:
          'The schema is the agent API. The server decides what an agent may do, not the adapter in front of it.',
      },
      {
        id: 'packages',
        title: 'Pieces you can reuse',
        description:
          'The Israeli file generators and the payroll engine are separate npm packages, usable without Accounter.',
      },
    ],
  },
  roadmap: {
    heading: {
      title: 'What we are building next',
      description:
        'Accounter is built in the open, so the roadmap is the issue tracker. These are the things on it that you would notice.',
    },
    statusLabels: { building: 'Being built', planned: 'Planned' },
    items: [
      {
        status: 'building',
        title: 'Oracle NetSuite',
        description:
          'Feed bank transactions from Accounter into NetSuite, and bring expense reports back as business trips.',
      },
      {
        status: 'building',
        title: 'Year-end trial balance',
        description: 'Opening and closing balances for the year, side by side.',
      },
      {
        status: 'building',
        title: 'A VAT report that knows what is missing',
        description: 'Every gap in the month listed before you file, not after.',
      },
      {
        status: 'building',
        title: 'Vacation reserve',
        description: 'Accrued vacation as a liability that follows payroll each month.',
      },
      {
        status: 'planned',
        title: 'Cash forecast',
        description: 'A calendar of the payments Accounter expects, in and out.',
      },
      {
        status: 'planned',
        title: 'Personal access tokens',
        description: 'Keys for the API and the AI connector, for scripts and scheduled agents.',
      },
      {
        status: 'planned',
        title: 'Loss carry-forward',
        description: 'Form 1344, carried from one year to the next.',
      },
      {
        status: 'planned',
        title: 'More of the annual audit',
        description: 'A reconciliations step and an automatic comparison with last year.',
      },
    ],
    follow: 'Follow it on GitHub',
  },
  access: {
    heading: {
      title: 'How to get in',
      description:
        'The hosted service is opened one company at a time, by invitation. Which of these are you?',
    },
    company: {
      title: 'You want Accounter for your company',
      description: 'Create a login and send us a request. We open a workspace for the company.',
      steps: [
        'Create a login, then send the request from the screen you land on: the company’s name and number, and the banks and cards it uses.',
        'We read the request and open a workspace for the company.',
        'Your invitation appears on that same screen. Accept it there: it stays open for seven days.',
        'Connect your banks and cards, forward your invoices to the workspace’s inbox and invite your accountant.',
      ],
      action: 'Create a login',
      orWrite: 'Or send the request by email to',
      copy: 'Copy the address',
      copied: 'Copied',
    },
    invited: {
      title: 'You were invited',
      description:
        'Open the invitation link and sign in with the address it was sent to. If you already signed in and were told “No workspace yet”, the invitation is waiting for you on that screen.',
      action: 'Log in',
    },
    selfHost: {
      title: 'You want to run it yourself',
      description:
        'Accounter is open source under the MIT licence. The README takes you through a local database, the server and the app.',
      action: 'Open the repository',
    },
  },
  faq: {
    heading: { title: 'Common questions' },
  },
  footer: {
    tagline: 'Open-source accounting software for Israeli companies.',
    maintainedBy: 'Maintained by',
  },
};

const HE: LandingContent = {
  dir: 'rtl',
  exampleNote: 'דוגמה. המספרים בדויים.',
  screenNote: 'מסך מתוך המערכת, עם הספרים של חברה לדוגמה. כל השמות והמספרים בדויים.',
  screens: {
    charges: {
      alt: 'מסך כל החיובים ב־Accounter, עם חיוב אחד פתוח: חיוב בנק של 472 שקלים לשקד ציוד משרדי, חשבונית המס ששולמה בו, ושתי פקודות היומן שנכתבו מהם, עם 400 הוצאות משרד ו־72 מע״מ תשומות.',
      caption: 'חיוב אחד במערכת: תנועת הבנק, החשבונית, ופקודות היומן שנכתבו מהשתיים.',
    },
    'vat-report': {
      alt: 'דוח המע״מ החודשי לנובמבר 2026, מסומן כמוכן להגשה: עסקאות חייבות של 64,500 שקלים, 11,610 מע״מ עליהן, 2,239 מע״מ תשומות ו־9,371 לתשלום, הסכום ששולם, לצד הכפתור שמפיק את קובץ PCN874.',
      caption: 'דוח מע״מ של חודש, מוכן להגשה.',
    },
    payroll: {
      alt: 'ריצת השכר של נובמבר 2026, סופית, לארבעה עובדים: ברוטו של 72,100 שקלים, 53,615 נטו לתשלום ועלות מעסיק של 90,814, שורת ניכויים לכל עובד, וסיכומי טופס 102 וקרנות הפנסיה וההשתלמות.',
      caption: 'חודש של שכר, מהברוטו ועד טופס 102.',
    },
    business: {
      alt: 'עמוד של לקוח, גליל מערכות שילוח, פתוח על החיובים שלו: ריטיינר חודשי של 56,640 שקלים כולל מע״מ לכל חודש ב־2026, כל אחד עם התשלום, החשבונית ופקודות היומן שלו.',
      caption: 'עמוד של לקוח: כל החיובים מולו, חודש אחר חודש.',
    },
  },
  nav: {
    sections: [
      { id: 'how-it-works', label: 'איך זה עובד' },
      { id: 'compliance', label: 'טפסים ודיווחים' },
      { id: 'payroll', label: 'שכר' },
      { id: 'agents', label: 'סוכני AI' },
      { id: 'open-source', label: 'קוד פתוח' },
      { id: 'faq', label: 'שאלות' },
    ],
    login: 'התחברות',
    requestAccess: 'בקשת גישה',
    otherLanguage: 'English',
    themeToDark: 'מעבר לתצוגה כהה',
    themeToLight: 'מעבר לתצוגה בהירה',
  },
  hero: {
    title: 'תוכנת הנהלת חשבונות שעושה את העבודה בעצמה.',
    subtitle:
      'Accounter קורא כל יום את הבנקים, הכרטיסים והמייל, מצליב כל תנועה לחשבונית שלה וכותב את פקודות היומן. המע״מ, השכר, הטפסים השנתיים והדוחות יוצאים מאותם ספרים. המערכת בקוד פתוח, ובנויה לחברות ישראליות.',
    requestAccess: 'בקשת גישה',
    seeHow: 'איך זה עובד',
    accessNote: 'כדי להיכנס, צרו משתמש ובקשו סביבת עבודה לחברה שלכם. כבר יש לכם משתמש?',
    login: 'התחברות',
  },
  example: {
    caption: 'תנועה אחת, כפי ש־Accounter שומר אותה',
    counterparty: 'שקד ציוד משרדי בע״מ',
    date: '12 בנובמבר 2026',
    status: 'הוצלב',
    transaction: { label: 'בנק', source: 'בנק הפועלים, הוראת קבע', amount: '−472.00' },
    document: { label: 'חשבונית', source: 'חשבונית מס 2291, נקראה מהמייל', amount: '472.00' },
    ledger: {
      label: 'יומן',
      debit: 'חובה',
      credit: 'זכות',
      rows: [
        { side: 'debit', account: 'הוצאות משרד', amount: '400.00' },
        { side: 'debit', account: 'מע״מ תשומות', amount: '72.00' },
        { side: 'credit', account: 'בנק הפועלים', amount: '472.00' },
      ],
    },
    vat: 'נכלל בדוח המע״מ של נובמבר',
  },
  how: {
    heading: {
      title: 'מהבנק ועד הקובץ לרשות המסים, בלי להקליד דבר בדרך',
      description:
        'שני סוגי קלט גולמי הופכים לפקודות יומן. היומן הופך לקבצים שמגישים ולדוחות שקוראים.',
    },
    stages: [
      { label: 'תנועות', caption: 'בנקים · כרטיסים · קריפטו · ני״ע · פיקדונות' },
      { label: 'מסמכים', caption: 'חשבוניות · קבלות · מייל · דרייב' },
      { label: 'יומן', caption: 'מוצלב, נוצר ומאומת' },
      { label: 'קבצי מס', caption: 'מע״מ · PCN874 · 6111 · 1214 · קובץ אחיד' },
      { label: 'דוחות', caption: 'רווח והפסד · מאזן · ביקורת שנתית' },
    ],
    note: 'כל שלב מתעדכן כשמגיעים נתונים חדשים, לא פעם בחודש.',
  },
  compliance: {
    heading: {
      title: 'הטפסים והקבצים שרשות המסים מבקשת',
      description: 'כל אחד מאלה יוצא מהספרים שלכם, בפורמט שהרשות מגדירה.',
    },
    columns: { code: 'טופס או קובץ', what: 'מה Accounter עושה' },
    rows: [
      {
        code: 'PCN874',
        title: 'קובץ הדיווח התקופתי למע״מ',
        description: 'נבנה מהחודש כפי שהוא, מאומת, ואז ננעל.',
        topic: 'pcn874',
      },
      {
        code: '6111',
        title: 'קידוד הדוחות הכספיים',
        description: 'נוצר, מפוענח ומאומת, עם קידוד עברית תקין.',
        topic: 'form-1214',
      },
      {
        code: 'קובץ אחיד',
        title: 'מבנה אחיד',
        description: 'INI.TXT ו־BKMVDATA.TXT לפי מפרט שע״ם 1.31.',
        topic: 'uniform-file',
      },
      {
        code: '1214',
        title: 'הדוח השנתי לחברה',
        description: 'עורך לטופס, והקובץ שהרשות מקבלת.',
        topic: 'form-1214',
      },
      {
        code: '973 · 901א',
        title: 'טופסי הטבות מס',
        description: 'למפעל מועדף ולמפעל טכנולוגי, מתוך מסלולי ההטבות שלכם.',
      },
      {
        code: '1342',
        title: 'טופס הפחת',
        description: 'לאורך שנים, להדפסה או כגיליון.',
      },
      {
        code: '102 · 126',
        title: 'דיווחי ניכויים של מעסיק',
        description: 'חודשי ושנתי, מתוך ריצות השכר.',
      },
      {
        code: '101 · 106',
        title: 'טופסי עובד',
        description: 'כרטיס העובד והאישור השנתי, כקובצי PDF.',
      },
      {
        code: 'מס״ב',
        title: 'זיכויים במס״ב',
        description: 'הקובץ שהבנק מקבל למשכורות ולספקים.',
      },
      {
        code: 'מספרי הקצאה',
        title: 'חשבוניות ישראל',
        description: 'במעקב על כל מסמך שדורש מספר.',
      },
      {
        code: 'רולינג',
        title: 'עמידה בהחלטת מיסוי',
        description: 'דוח לעסק שפועל תחת החלטת מיסוי.',
      },
    ],
  },
  payroll: {
    heading: {
      title: 'השכר רץ בתוך אותם ספרים',
      description:
        'הריצה החודשית, התלושים, הטפסים וקובץ ההעברה לבנק מתחילים באותו יומן שבו הם נרשמים בסוף.',
    },
    points: [
      {
        title: 'ריצה חודשית',
        description: 'עובדים, תנאי שכר, קרנות פנסיה, תגמולי מילואים והחזרי הוצאות עם המשכורת.',
      },
      {
        title: 'הטפסים מגיעים איתה',
        description: 'תלושים וטפסי 101, 102, 106 ו־126 כקובצי PDF, מאותה ריצה.',
      },
      {
        title: 'משלמים מקובץ מס״ב',
        description: 'קובץ הזיכויים לבנק נוצר בשבילכם. על כל תשלום עדיין חותם אדם.',
      },
      {
        title: 'נסגר מעצמו',
        description: 'כשהמשכורות יוצאות מהבנק, תנועות השכר מתמלאות ונבדקות מול הריצה.',
      },
    ],
    slip: {
      title: 'תלוש שכר',
      period: 'נובמבר 2026',
      rows: [
        { label: 'שכר ברוטו', value: '24,000' },
        { label: 'מס הכנסה', value: '−3,410' },
        { label: 'ביטוח לאומי ובריאות', value: '−1,720' },
        { label: 'פנסיה, חלק העובד', value: '−1,440' },
      ],
      net: { label: 'נטו לבנק', value: '₪17,430' },
      filesTitle: 'נוצר עם הריצה הזאת',
      files: ['תלוש PDF', 'טופס 102', 'קובץ מס״ב', 'דוח פנסיה'],
    },
  },
  features: {
    heading: {
      title: 'וכל השאר שספרים של חברה צריכים',
      description: 'העבודה היומיומית והדיווח של סוף השנה נעשים מול אותם נתונים.',
    },
    items: [
      {
        title: 'תצוגה אחת לכל תנועה',
        description: 'תנועה, מסמך ופקודות יומן מחוברים יחד, ברשימה שנטענת תוך כדי גלילה.',
      },
      {
        title: 'הצלבה',
        description: 'מסמכים ותנועות מוצאים זה את זה. מה שלא בטוח מסומן לבדיקה.',
      },
      {
        title: 'סידור בלחיצה',
        description:
          'עמלות בנק ממוזגות להעברות שלהן וחשבוניות לתשלומים שמזכירים אותן, כהצעות שאתם מאשרים.',
      },
      {
        title: 'דיונים על כל דבר',
        description:
          'פותחים נושא על תנועה, מסמך או העברה. מתייגים עמית, סוגרים, ומסננים לפי מה שפתוח.',
      },
      {
        title: 'ביקורת שנתית, שלב אחרי שלב',
        description: 'סוף שנה מודרך: הגדרות החברה, בדיקות, תבניות עבודה, ואז תבניות סופיות נעולות.',
      },
      {
        title: 'דוחות עם היסטוריה',
        description:
          'בונים דוח, שומרים כתבנית, מצלמים מצב, ורואים בדיוק מה השתנה מאז שרואה החשבון אישר.',
      },
      {
        title: 'ניירות ערך',
        description: 'אחזקות, רווחי הון בשיטת FIFO, שווי הוגן לסוף שנה והדוח החצי־שנתי.',
      },
      {
        title: 'פיקדונות ופחת',
        description: 'פיקדונות עם אירועי המס שלהם על ציר זמן. נכסים עם מימושים ועלות במטבע חוץ.',
      },
      {
        title: 'מע״מ חודשי',
        description: 'קובץ PCN874 נבנה מעצמו כשהמסמכים מגיעים. מתקנים מה שסומן, מאמתים ונועלים.',
      },
      {
        title: 'מטבע חוץ וקריפטו',
        description: 'שער יציג ושער בנק זה לצד זה, שערוך לסוף שנה והצמדה למדד מהלמ״ס.',
      },
      {
        title: 'לקוחות וספקים',
        description: 'חוזים, חיוב חוזר והפקה בחשבונית ירוקה, כשמספרי ההקצאה מטופלים בשבילכם.',
      },
      {
        title: 'כמה עסקים',
        description: 'יותר מעסק אחד בסביבת עבודה, לכל אחד יומן ודיווחים משלו.',
      },
    ],
  },
  roles: {
    heading: {
      title: 'כולם עובדים על אותו יומן',
      description: 'בין אם אתם ארבעה, ארבעים או אחד.',
    },
    items: [
      {
        title: 'הנהלת חשבונות',
        description: 'עוברים על תור קצר של חריגים. כל השאר כבר הוצלב, סווג ונרשם.',
      },
      {
        title: 'רואה חשבון',
        description:
          'מאשרים תנועות, נועלים את היומן, סוגרים מע״מ כל חודש ועוברים על הביקורת השנתית שלב אחרי שלב.',
      },
      {
        title: 'סמנכ״ל כספים',
        description: 'יתרות חיות בכל חשבון ומטבע, רווח והפסד ודוחות מנתוני היומן האמיתיים.',
      },
      {
        title: 'מנכ״ל',
        description:
          'פותחים את המערכת, רואים מספרים שנכונים להיום, ומקבלים את ההחלטות המעטות שצריכות אדם.',
      },
      {
        title: 'עובדים',
        description: 'נכנסים לעמוד משלהם עם תלושי השכר והטפסים השנתיים.',
      },
      {
        title: 'סוכן AI',
        description: 'קורא ומשנה את הספרים דרך אותו API של המערכת, בגבולות שהשרת קובע.',
      },
    ],
  },
  agents: {
    heading: {
      title: 'API שסוכן AI יכול להשתמש בו בבטחה',
      description:
        'Claude ועוזרים אחרים עובדים דרך אותו GraphQL API של המערכת. מה שאתם יכולים לעשות, הם יכולים ללמוד לעשות, בגבולות שהשרת קובע.',
    },
    toolsTitle: 'ארבעה כלים, כל המערכת',
    tools: [
      { name: 'search', description: 'מוצא את החלק בסכמה שהמשימה צריכה' },
      { name: 'query', description: 'קורא, סופר ומסכם' },
      { name: 'mutate', description: 'משנה נתונים, כשהשרת מרשה' },
      { name: 'feedback', description: 'מספר לנו מה היה חסר' },
    ],
    guardsTitle: 'מה שומר על הספרים',
    guards: [
      'מחובר בשמכם, ומוגבל לעסקים שאתם חברים בהם.',
      'שינוי סגור בפני סוכנים עד שהשדה שלו מסומן בשבילם.',
      'כל שינוי אפשר להריץ קודם על יבש, ולראות את התוצאה בלי לשמור דבר.',
      'מחיקה או מיזוג מחזירים תצוגה מקדימה ומחכים לאישור שלכם.',
    ],
    connectBefore: 'מחברים אותו ב־',
    connectAfter: ' ברגע שיש לכם סביבת עבודה.',
    transcriptTitle: 'שיחה לדוגמה',
    speakers: { you: 'אתם', agent: 'הסוכן' },
    transcript: [
      { who: 'you', text: 'אילו לקוחות עדיין חייבים לנו על הרבעון שעבר?' },
      { who: 'tool', text: 'search  "open invoices by client"' },
      { who: 'tool', text: 'query   documents { … }  reduce: sum by client' },
      { who: 'agent', text: 'שלושה לקוחות, ₪84,200 בסך הכול. הגדול מביניהם באיחור של 41 יום.' },
      { who: 'you', text: 'תמזג את שני החיובים הכפולים של AWS ממרץ.' },
      { who: 'tool', text: 'mutate  mergeCharges  →  preview, needs confirm' },
      { who: 'agent', text: 'הפעולה ממזגת 2 תנועות ואי אפשר לבטל אותה. לאשר?' },
    ],
  },
  integrations: {
    heading: {
      title: 'הנתונים שלכם מגיעים לבד',
      description: 'מה שאפשר לקרוא ישירות, נקרא ישירות. את השאר מעבירים במייל.',
    },
    groups: [
      {
        title: 'בנקים',
        items: ['בנק הפועלים', 'בנק לאומי', 'דיסקונט', 'אוצר החייל', 'Payoneer'],
      },
      {
        title: 'כרטיסים',
        items: ['ישראכרט', 'אמריקן אקספרס', 'כאל', 'מקס', 'לאומי קארד'],
      },
      {
        title: 'קריפטו וניירות ערך',
        items: ['Kraken', 'Etherscan', 'Etana', 'מחירי CoinMarketCap', 'שערי ניירות ערך'],
      },
      {
        title: 'חשבוניות ואנשים',
        items: ['חשבונית ירוקה, דו־כיווני', 'Deel', 'קבלות Stripe', 'מס״ב'],
      },
      {
        title: 'מסמכים',
        items: ['תיבת מייל לכל עסק', 'Google Drive', 'קריאת מסמכים ב־AI'],
      },
      {
        title: 'שערים ומרשמים',
        items: ['שערי בנק ישראל', 'מדד המחירים של הלמ״ס', 'רשות התאגידים'],
      },
      {
        title: 'AI ו־API',
        items: ['Claude', 'כל לקוח MCP', 'GraphQL API'],
      },
    ],
  },
  openSource: {
    heading: {
      title: 'קוד פתוח, כולו',
      description:
        'הספרים שלכם צריכים לשרוד כל ספק. הריצו את Accounter בעצמכם, קראו כל שורה, הרחיבו אותו, או תנו לנו להריץ בשבילכם.',
    },
    items: [
      {
        id: 'repo',
        title: 'כל המערכת פתוחה',
        description: 'מנוע היומן, הקריאה מהבנקים, מחוללי הדוחות והממשק, ברישיון MIT.',
      },
      {
        id: 'api',
        title: 'API על הכול',
        description: 'GraphQL API על כל מה שרואים. בנו תצוגות, אוטומציות ואינטגרציות משלכם.',
      },
      {
        id: 'agents',
        title: 'בנוי לסוכנים',
        description: 'הסכמה היא ה־API של הסוכן. השרת מחליט מה מותר לסוכן, לא המתאם שלפניו.',
      },
      {
        id: 'packages',
        title: 'חלקים לשימוש חוזר',
        description: 'מחוללי הקבצים הישראליים ומנוע השכר הם חבילות npm נפרדות, גם בלי Accounter.',
      },
    ],
  },
  roadmap: {
    heading: {
      title: 'על מה אנחנו עובדים עכשיו',
      description:
        'Accounter נבנה בגלוי, כך שמפת הדרכים היא רשימת הנושאים הפתוחים. אלה הדברים מתוכה שתרגישו.',
    },
    statusLabels: { building: 'בבנייה', planned: 'מתוכנן' },
    items: [
      {
        status: 'building',
        title: 'Oracle NetSuite',
        description:
          'הזנת תנועות הבנק מ־Accounter אל NetSuite, והחזרת דוחות הוצאות כנסיעות עסקיות.',
      },
      {
        status: 'building',
        title: 'מאזן בוחן לסוף שנה',
        description: 'יתרות פתיחה וסגירה לשנה, זו לצד זו.',
      },
      {
        status: 'building',
        title: 'דוח מע״מ שיודע מה חסר',
        description: 'כל חוסר בחודש מופיע לפני ההגשה, לא אחריה.',
      },
      {
        status: 'building',
        title: 'עתודה לחופשה',
        description: 'ימי חופשה שנצברו כהתחייבות שמתעדכנת עם השכר כל חודש.',
      },
      {
        status: 'planned',
        title: 'תחזית תזרים',
        description: 'לוח שנה של התשלומים ש־Accounter מצפה להם, נכנסים ויוצאים.',
      },
      {
        status: 'planned',
        title: 'מפתחות גישה אישיים',
        description: 'מפתחות ל־API ולמחבר ה־AI, לסקריפטים ולסוכנים מתוזמנים.',
      },
      {
        status: 'planned',
        title: 'העברת הפסדים',
        description: 'טופס 1344, משנה לשנה.',
      },
      {
        status: 'planned',
        title: 'עוד מהביקורת השנתית',
        description: 'שלב התאמות והשוואה אוטומטית לשנה הקודמת.',
      },
    ],
    follow: 'לעקוב ב־GitHub',
  },
  access: {
    heading: {
      title: 'איך נכנסים',
      description: 'השירות המנוהל נפתח חברה אחרי חברה, בהזמנה. מי מאלה אתם?',
    },
    company: {
      title: 'רוצים את Accounter לחברה שלכם',
      description: 'צרו משתמש ושלחו לנו בקשה. אנחנו פותחים סביבת עבודה לחברה.',
      steps: [
        'צרו משתמש ושלחו את הבקשה מהמסך שאליו תגיעו: שם החברה ומספר הח.פ., והבנקים והכרטיסים שלה.',
        'אנחנו קוראים את הבקשה ופותחים סביבת עבודה לחברה.',
        'ההזמנה מופיעה באותו מסך. מאשרים אותה שם: היא תקפה לשבעה ימים.',
        'מחברים את הבנקים והכרטיסים, מעבירים חשבוניות לתיבת המייל של סביבת העבודה ומזמינים את רואה החשבון.',
      ],
      action: 'יצירת משתמש',
      orWrite: 'או שלחו את הבקשה במייל אל',
      copy: 'העתקת הכתובת',
      copied: 'הועתק',
    },
    invited: {
      title: 'קיבלתם הזמנה',
      description:
        'פתחו את קישור ההזמנה והתחברו עם הכתובת שאליה נשלח. אם כבר התחברתם וקיבלתם את ההודעה ״אין עדיין סביבת עבודה״, ההזמנה מחכה לכם באותו מסך.',
      action: 'התחברות',
    },
    selfHost: {
      title: 'רוצים להריץ בעצמכם',
      description:
        'Accounter הוא קוד פתוח ברישיון MIT. קובץ ה־README מלווה אתכם בהקמת מסד נתונים מקומי, השרת והממשק.',
      action: 'למאגר הקוד',
    },
  },
  faq: {
    heading: { title: 'שאלות נפוצות' },
  },
  footer: {
    tagline: 'תוכנת הנהלת חשבונות בקוד פתוח לחברות בישראל.',
    maintainedBy: 'מנוהל על ידי',
  },
};

export const CONTENT: Record<LandingLang, LandingContent> = { en: EN, he: HE };
