import {
  BarChartBig,
  BookOpenCheck,
  Bot,
  Building2,
  Calculator,
  CandlestickChart,
  ClipboardCheck,
  Coins,
  Files,
  GitCompareArrows,
  HandCoins,
  Handshake,
  Landmark,
  LineChart,
  MessagesSquare,
  PiggyBank,
  Puzzle,
  Receipt,
  Target,
  UserRound,
  Workflow,
  type LucideIcon,
} from 'lucide-react';

/**
 * Copy for the public landing page, kept out of the JSX so wording can be edited
 * without touching layout. Nothing here is fetched — the page is static by design.
 *
 * The page is bilingual: every visitor-facing string lives twice, under
 * `CONTENT.he` (the default) and `CONTENT.en`. Components read the active copy
 * through `useLandingContent()` and never hardcode prose.
 *
 * Every claim here is about something on `main`, apart from the roadmap section,
 * whose items say whether they are being built or only planned. Figures in the
 * mock panels (balances, a payslip) are invented examples.
 */

/**
 * Accounter is invitation-only (see `screens/welcome.tsx`), so this is the only
 * way in for a visitor without an account. `accounter.tax` already runs
 * Cloudflare Email Routing for the per-tenant ingestion aliases, so an alias on
 * the same zone is the cheapest destination to keep working.
 */
export const REQUEST_ACCESS_URL = 'mailto:hello@accounter.tax';

export const GITHUB_URL = 'https://github.com/Urigo/accounter-fullstack';

export const ROADMAP_URL = `${GITHUB_URL}/issues`;

export const MCP_URL = 'https://mcp.accounter.tax';

export type LandingLang = 'en' | 'he';

export type LandingSection = {
  id: string;
  label: string;
};

export type SectionHeadingContent = {
  eyebrow: string;
  title: string;
  description?: string;
};

/** A run of headline text; `mark` draws the highlighter behind it. */
export type TitleSegment = { text: string; mark?: boolean };

export type Feature = {
  icon: LucideIcon;
  title: string;
  description: string;
  /** Added since the page was last written: gets the "New" tag. */
  isNew?: boolean;
};

export type IntegrationGroup = {
  title: string;
  items: string[];
};

export type ComplianceRow = {
  /** The form or file as the Tax Authority names it. Set left to right, in mono. */
  code: string;
  title: string;
  description: string;
  isNew?: boolean;
};

export type PipelineStage = {
  icon: LucideIcon;
  label: string;
  caption: string;
};

export type Role = {
  icon: LucideIcon;
  title: string;
  description: string;
  replaces: string;
};

export type MockRowTone = 'ok' | 'ai' | 'warn';

export type RoadmapStatus = 'building' | 'planned';

export type RoadmapItem = {
  status: RoadmapStatus;
  title: string;
  description: string;
};

/** Who is speaking in the agent transcript. `tool` lines are calls, set in mono. */
export type TranscriptLine = { who: 'you' | 'agent' | 'tool'; text: string };

export type LandingContent = {
  dir: 'ltr' | 'rtl';
  /** Shown on anything added since the page was last written. */
  newLabel: string;
  nav: {
    sections: LandingSection[];
    login: string;
    requestAccess: string;
  };
  hero: {
    kicker: string;
    titleLines: TitleSegment[][];
    subtitle: string;
    requestAccess: string;
    seeHow: string;
    facts: { value: string; label: string }[];
  };
  /** The "system example" panel: a static sketch of the daily dashboard. */
  mock: {
    title: string;
    sync: string;
    stats: { value: string; label: string }[];
    pipeTitle: string;
    rows: { tag: string; tone: MockRowTone; text: string }[];
    queueTitle: string;
    queue: { text: string; action: string }[];
  };
  pipelineStages: PipelineStage[];
  how: {
    heading: SectionHeadingContent;
    /** Rendered next to the pipeline: the whole thing runs live, not in batches. */
    note: string;
  };
  roles: {
    heading: SectionHeadingContent;
    items: Role[];
  };
  payroll: {
    heading: SectionHeadingContent;
    points: { title: string; description: string }[];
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
  features: {
    heading: SectionHeadingContent;
    items: Feature[];
    chips: string[];
  };
  compliance: {
    heading: SectionHeadingContent;
    columns: { code: string; what: string };
    rows: ComplianceRow[];
  };
  integrations: {
    heading: SectionHeadingContent;
    groups: IntegrationGroup[];
  };
  roadmap: {
    heading: SectionHeadingContent;
    statusLabels: Record<RoadmapStatus, string>;
    items: RoadmapItem[];
    follow: string;
  };
  openSource: {
    heading: SectionHeadingContent;
    /** `id` picks the brand-icon row the card renders instead of prose links. */
    cards: { id: 'repo' | 'api' | 'agents' | 'packages'; title: string; description: string }[];
  };
  footer: {
    title: string;
    description: string;
    requestAccess: string;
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
  newLabel: 'New',
  nav: {
    sections: [
      { id: 'how-it-works', label: 'How it works' },
      { id: 'payroll', label: 'Payroll' },
      { id: 'agents', label: 'AI agents' },
      { id: 'compliance', label: 'Israel-ready' },
      { id: 'integrations', label: 'Integrations' },
      { id: 'roadmap', label: 'Roadmap' },
    ],
    login: 'Log in',
    requestAccess: 'Request access',
  },
  hero: {
    kicker: 'The open-source finance system for Israeli businesses',
    titleLines: [
      [{ text: 'Your books, ' }, { text: 'on autopilot.', mark: true }],
      [{ text: 'Your business, in control.' }],
    ],
    subtitle:
      'Accounter reads your banks, cards and email every day, matches each transaction to its document and writes the ledger. Payroll, VAT, the annual forms and your reports come out of the same books. You manage; it does the typing.',
    requestAccess: 'Request access',
    seeHow: 'See how it works',
    facts: [
      { value: '11', label: 'banks and card issuers read daily' },
      { value: '12+', label: 'Tax Authority forms and files' },
      { value: '4', label: 'tools are all an AI agent needs' },
      { value: 'MIT', label: 'open source, every line of it' },
    ],
  },
  mock: {
    title: 'Today',
    sync: 'Banks synced 06:40',
    stats: [
      { value: '₪1,451,230', label: 'Cash · 7 accounts' },
      { value: '+₪214,500', label: 'Net this month' },
      { value: '12', label: 'Need your review' },
    ],
    pipeTitle: 'Last 24 hours',
    rows: [
      { tag: 'SYNCED', tone: 'ok', text: '38 transactions from 4 banks and 3 cards' },
      { tag: 'READ', tone: 'ai', text: '11 documents read from email' },
      { tag: 'MATCHED', tone: 'ok', text: '31 charges matched and posted to the ledger' },
      { tag: 'REVIEW', tone: 'warn', text: '4 low-confidence matches waiting for you' },
    ],
    queueTitle: 'Waiting for you',
    queue: [
      { text: 'AWS invoice ↔ Isracard charge · 0.87', action: 'Approve' },
      { text: 'VAT July · 92% ready · 3 items missing', action: 'Close month' },
    ],
  },
  pipelineStages: [
    {
      icon: Landmark,
      label: 'Transactions',
      caption: 'banks · cards · crypto · securities · deposits',
    },
    { icon: Files, label: 'Documents', caption: 'invoices · receipts · email · Drive' },
    { icon: Calculator, label: 'Ledger', caption: 'matched, generated and validated' },
    { icon: HandCoins, label: 'Tax files', caption: 'VAT · PCN874 · 6111 · 1214 · uniform' },
    { icon: BarChartBig, label: 'Reports', caption: 'P&L · balance · annual audit' },
  ],
  how: {
    heading: {
      eyebrow: 'How it works',
      title: 'From raw data to filed reports, with nothing typed in between',
      description:
        'Two kinds of raw input become ledger records. The ledger becomes the files you file and the reports you read.',
    },
    note: 'Every stage updates when new data arrives, not once a month.',
  },
  roles: {
    heading: {
      eyebrow: 'One system, from bookkeeper to CEO',
      title: 'The work of a whole finance team',
      description:
        'Everyone works on the same living ledger, whether you are four people, forty or one. Now your employees and your AI agent do too.',
    },
    items: [
      {
        icon: BookOpenCheck,
        title: 'Bookkeeper',
        description:
          'Reviews a short queue of exceptions. Everything else is already matched, categorised and posted.',
        replaces: 'Instead of: hours of typing and chasing paper',
      },
      {
        icon: ClipboardCheck,
        title: 'Accountant',
        description:
          'Approves charges, locks the ledger, closes VAT each month and walks the annual audit step by step.',
        replaces: 'Instead of: the month-end scramble',
      },
      {
        icon: LineChart,
        title: 'CFO',
        description:
          'Live balances in every account and currency, P&L and reports built from real ledger data.',
        replaces: 'Instead of: stale spreadsheets',
      },
      {
        icon: Target,
        title: 'CEO',
        description:
          'Opens the app, sees three numbers that are true today, and makes the few decisions that need a person.',
        replaces: 'Instead of: flying blind',
      },
      {
        icon: UserRound,
        title: 'Employee',
        description:
          'Signs in to their own page for payslips and annual statements. No more asking for a PDF.',
        replaces: 'Instead of: payslips by email',
      },
      {
        icon: Bot,
        title: 'AI agent',
        description:
          'Reads and changes the books through the same API as the app, inside the limits the server sets.',
        replaces: 'Instead of: copying numbers into a chat',
      },
    ],
  },
  payroll: {
    heading: {
      eyebrow: 'Payroll',
      title: 'Payroll now runs inside your books',
      description:
        'Salaries used to arrive as files from somewhere else. Now the monthly run, the payslips, the forms and the bank transfer file all start from the same ledger they end up in.',
    },
    points: [
      {
        title: 'A monthly run, not a spreadsheet',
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
  agents: {
    heading: {
      eyebrow: 'AI agents',
      title: 'Your books have an API that an agent can use safely',
      description:
        'Accounter does not bolt a chatbot onto the side. Claude and other assistants work through the same GraphQL API as the app, so anything you can do, they can learn to do, and nothing they do skips the rules.',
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
    connectAfter: ' once you have an account.',
    transcriptTitle: 'A conversation with your books',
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
  features: {
    heading: {
      eyebrow: 'Features',
      title: 'Everything an Israeli company needs, in one place',
      description:
        "Accounter is not a reporting layer on top of someone else's books. The daily work and the year-end filing happen against the same data.",
    },
    items: [
      {
        icon: Receipt,
        title: 'One view of every charge',
        description:
          'Transaction, document and ledger records tied together, in a list that loads as you scroll.',
      },
      {
        icon: Puzzle,
        title: 'Smart matching',
        description:
          'Documents and transactions find each other. Anything uncertain is flagged for review.',
      },
      {
        icon: Workflow,
        title: 'One-click clean-ups',
        description:
          'Bank fees merged into their transfers and invoices into the payments that name them, as suggestions you approve.',
        isNew: true,
      },
      {
        icon: MessagesSquare,
        title: 'Discussions on anything',
        description:
          'Open an issue on a charge, a document or a transaction. Mention a colleague, resolve it, filter by what is open.',
        isNew: true,
      },
      {
        icon: ClipboardCheck,
        title: 'Annual audit, step by step',
        description:
          'A guided year-end: company setup, validations, working templates, then locked final ones.',
        isNew: true,
      },
      {
        icon: GitCompareArrows,
        title: 'Reports that remember',
        description:
          'Build a report, save it as a template, snapshot it, and see exactly what changed since the accountant approved it.',
        isNew: true,
      },
      {
        icon: CandlestickChart,
        title: 'Securities',
        description:
          'Holdings, FIFO capital gains, year-end fair value and the semi-annual securities tax report.',
        isNew: true,
      },
      {
        icon: PiggyBank,
        title: 'Deposits and depreciation',
        description:
          'Bank deposits with their tax events on a timeline. Assets with disposals and foreign-currency cost.',
        isNew: true,
      },
      {
        icon: Calculator,
        title: 'Monthly VAT, done',
        description:
          'The PCN874 file assembles itself as documents arrive. Fix what is flagged, validate and lock.',
      },
      {
        icon: Coins,
        title: 'Foreign currency and crypto',
        description:
          'Official and bank rates side by side, year-end revaluation and CPI linkage from the statistics bureau.',
      },
      {
        icon: Handshake,
        title: 'Customers and suppliers',
        description:
          'Contracts, recurring billing and Green Invoice issuing, with allocation numbers handled for you.',
      },
      {
        icon: Building2,
        title: 'Multi-business',
        description: 'Several businesses in one workspace, each with its own ledger and filings.',
      },
    ],
    chips: [
      'AI document reading',
      'Email ingestion log',
      'Accountant approvals',
      'Ledger locking',
      'Ledger validation',
      'IRS-code classification',
      'Business trips',
      'Dividends and withholding',
      'Company registry lookup',
      'CSV and Excel export',
    ],
  },
  compliance: {
    heading: {
      eyebrow: 'Israel-ready, to the letter',
      title: 'Compliance is not an add‑on. It is the foundation.',
      description:
        "Accounter speaks the Tax Authority's language. Each of these comes out of your own books, in the format the authority specifies.",
    },
    columns: { code: 'Form or file', what: 'What Accounter does' },
    rows: [
      {
        code: 'PCN874',
        title: 'Periodic VAT file',
        description: 'Built from the month as it stands, validated, then locked.',
      },
      {
        code: '6111',
        title: 'Annual financial report codes',
        description: 'Generated, parsed and validated, with correct Hebrew encoding.',
      },
      {
        code: 'קובץ אחיד',
        title: 'Uniform format',
        description: 'INI.TXT and BKMVDATA.TXT to SHAAM specification 1.31.',
      },
      {
        code: '1214',
        title: 'Annual corporate tax return',
        description: 'An editor for the form, and the file the authority takes.',
        isNew: true,
      },
      {
        code: '973 · 901א',
        title: 'Tax-incentive forms',
        description: 'For preferred and technological enterprises, from your incentive regimes.',
        isNew: true,
      },
      {
        code: '1342',
        title: 'Depreciation schedule',
        description: 'Across years, to print or as a spreadsheet.',
        isNew: true,
      },
      {
        code: '102 · 126',
        title: 'Employer withholding reports',
        description: 'Monthly and annual, from the payroll runs.',
        isNew: true,
      },
      {
        code: '101 · 106',
        title: 'Employee forms',
        description: 'The employee card and the annual statement, as PDFs.',
        isNew: true,
      },
      {
        code: 'מס״ב',
        title: 'MASAV credit transfers',
        description: 'The file your bank takes for salaries and suppliers.',
        isNew: true,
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
  integrations: {
    heading: {
      eyebrow: 'Integrations',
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
  roadmap: {
    heading: {
      eyebrow: 'Roadmap',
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
  openSource: {
    heading: {
      eyebrow: 'Open infrastructure',
      title: 'Software you can rely on for decades',
      description:
        'Your books should outlive any vendor. Run Accounter yourself, read every line, extend it, or let us run it for you.',
    },
    cards: [
      {
        id: 'repo',
        title: 'Open source, truly',
        description:
          'The whole platform is public: ledger engine, bank scrapers, report generators and interface. Not open-core, not a trial.',
      },
      {
        id: 'api',
        title: 'API-first',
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
  footer: {
    title: 'Stop keeping books by hand',
    description:
      'Tell us about your business and we will set up a workspace for you and your accountant.',
    requestAccess: 'Request access',
    maintainedBy: 'Maintained by',
  },
};

const HE: LandingContent = {
  dir: 'rtl',
  newLabel: 'חדש',
  nav: {
    sections: [
      { id: 'how-it-works', label: 'איך זה עובד' },
      { id: 'payroll', label: 'שכר' },
      { id: 'agents', label: 'סוכני AI' },
      { id: 'compliance', label: 'מותאם לישראל' },
      { id: 'integrations', label: 'אינטגרציות' },
      { id: 'roadmap', label: 'מה בדרך' },
    ],
    login: 'התחברות',
    requestAccess: 'בקשת גישה',
  },
  hero: {
    kicker: 'מערכת הכספים בקוד פתוח לעסקים ישראליים',
    titleLines: [
      [{ text: 'הנהלת החשבונות שלכם, ' }, { text: 'על טייס אוטומטי.', mark: true }],
      [{ text: 'העסק שלכם, בשליטה מלאה.' }],
    ],
    subtitle:
      'Accounter קורא כל יום את הבנקים, הכרטיסים והמייל, מצליב כל תנועה למסמך שלה וכותב את פקודות היומן. השכר, המע״מ, הטפסים השנתיים והדוחות יוצאים מאותם ספרים. אתם מנהלים, והוא מקליד.',
    requestAccess: 'בקשת גישה',
    seeHow: 'איך זה עובד',
    facts: [
      { value: '11', label: 'בנקים וחברות אשראי נקראים כל יום' },
      { value: '+12', label: 'טפסים וקבצים לרשות המסים' },
      { value: '4', label: 'כלים הם כל מה שסוכן AI צריך' },
      { value: 'MIT', label: 'קוד פתוח, כל שורה' },
    ],
  },
  mock: {
    title: 'היום',
    sync: 'בנקים סונכרנו 06:40',
    stats: [
      { value: '₪1,451,230', label: 'מזומן · 7 חשבונות' },
      { value: '+₪214,500', label: 'נטו החודש' },
      { value: '12', label: 'ממתינים לאישורך' },
    ],
    pipeTitle: '24 השעות האחרונות',
    rows: [
      { tag: 'סונכרן', tone: 'ok', text: '38 תנועות מ־4 בנקים ו־3 כרטיסים' },
      { tag: 'נקרא', tone: 'ai', text: '11 מסמכים נקראו מהמייל' },
      { tag: 'הוצלב', tone: 'ok', text: '31 תנועות הוצלבו ונרשמו ביומן' },
      { tag: 'לבדיקה', tone: 'warn', text: '4 התאמות בביטחון נמוך ממתינות לך' },
    ],
    queueTitle: 'ממתין לך',
    queue: [
      { text: 'חשבונית AWS ↔ חיוב ישראכרט · 0.87', action: 'אישור' },
      { text: 'מע״מ יולי · 92% מוכן · 3 חוסרים', action: 'סגירת חודש' },
    ],
  },
  pipelineStages: [
    {
      icon: Landmark,
      label: 'תנועות',
      caption: 'בנקים · כרטיסים · קריפטו · ני״ע · פיקדונות',
    },
    { icon: Files, label: 'מסמכים', caption: 'חשבוניות · קבלות · מייל · דרייב' },
    { icon: Calculator, label: 'יומן', caption: 'מוצלב, נוצר ומאומת' },
    { icon: HandCoins, label: 'קבצי מס', caption: 'מע״מ · PCN874 · 6111 · 1214 · קובץ אחיד' },
    { icon: BarChartBig, label: 'דוחות', caption: 'רווח והפסד · מאזן · ביקורת שנתית' },
  ],
  how: {
    heading: {
      eyebrow: 'איך זה עובד',
      title: 'מנתונים גולמיים לדוחות מוגשים, בלי להקליד דבר בדרך',
      description:
        'שני סוגי קלט גולמי הופכים לפקודות יומן. היומן הופך לקבצים שמגישים ולדוחות שקוראים.',
    },
    note: 'כל שלב מתעדכן כשמגיעים נתונים חדשים, לא פעם בחודש.',
  },
  roles: {
    heading: {
      eyebrow: 'מערכת אחת, מהנהלת החשבונות ועד המנכ״ל',
      title: 'העבודה של צוות כספים שלם',
      description:
        'כולם עובדים על אותו יומן חי, בין אם אתם ארבעה, ארבעים או אחד. עכשיו גם העובדים וסוכן ה־AI שלכם.',
    },
    items: [
      {
        icon: BookOpenCheck,
        title: 'הנהלת חשבונות',
        description: 'עוברים על תור קצר של חריגים. כל השאר כבר הוצלב, סווג ונרשם.',
        replaces: 'במקום: שעות של הקלדה ורדיפה אחרי ניירת',
      },
      {
        icon: ClipboardCheck,
        title: 'רואה חשבון',
        description:
          'מאשרים תנועות, נועלים את היומן, סוגרים מע״מ כל חודש ועוברים על הביקורת השנתית שלב אחרי שלב.',
        replaces: 'במקום: הלחץ של סוף החודש',
      },
      {
        icon: LineChart,
        title: 'סמנכ״ל כספים',
        description: 'יתרות חיות בכל חשבון ומטבע, רווח והפסד ודוחות מנתוני היומן האמיתיים.',
        replaces: 'במקום: אקסלים לא מעודכנים',
      },
      {
        icon: Target,
        title: 'מנכ״ל',
        description:
          'פותחים את המערכת, רואים שלושה מספרים שנכונים להיום, ומקבלים את ההחלטות המעטות שצריכות אדם.',
        replaces: 'במקום: טיסה על עיוור',
      },
      {
        icon: UserRound,
        title: 'עובדים',
        description: 'נכנסים לעמוד משלהם עם תלושי השכר והטפסים השנתיים. בלי לבקש PDF.',
        replaces: 'במקום: תלושים במייל',
      },
      {
        icon: Bot,
        title: 'סוכן AI',
        description: 'קורא ומשנה את הספרים דרך אותו API של המערכת, בגבולות שהשרת קובע.',
        replaces: 'במקום: להעתיק מספרים לצ׳אט',
      },
    ],
  },
  payroll: {
    heading: {
      eyebrow: 'שכר',
      title: 'השכר רץ עכשיו בתוך הספרים שלכם',
      description:
        'פעם המשכורות הגיעו כקבצים ממקום אחר. עכשיו הריצה החודשית, התלושים, הטפסים וקובץ ההעברה לבנק מתחילים באותו יומן שבו הם נרשמים בסוף.',
    },
    points: [
      {
        title: 'ריצה חודשית, לא אקסל',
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
  agents: {
    heading: {
      eyebrow: 'סוכני AI',
      title: 'לספרים שלכם יש API שסוכן יכול להשתמש בו בבטחה',
      description:
        'Accounter לא מדביק צ׳אטבוט בצד. Claude ועוזרים אחרים עובדים דרך אותו GraphQL API של המערכת, כך שכל מה שאתם יכולים לעשות הם יכולים ללמוד לעשות, ושום דבר שהם עושים לא עוקף את הכללים.',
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
    connectAfter: ' ברגע שיש לכם חשבון.',
    transcriptTitle: 'שיחה עם הספרים שלכם',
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
  features: {
    heading: {
      eyebrow: 'יכולות',
      title: 'כל מה שחברה ישראלית צריכה, במקום אחד',
      description:
        'Accounter הוא לא שכבת דוחות מעל ספרים של מישהו אחר. העבודה היומיומית והדיווח של סוף השנה נעשים מול אותם נתונים.',
    },
    items: [
      {
        icon: Receipt,
        title: 'תצוגה אחת לכל תנועה',
        description: 'תנועה, מסמך ופקודות יומן מחוברים יחד, ברשימה שנטענת תוך כדי גלילה.',
      },
      {
        icon: Puzzle,
        title: 'הצלבה חכמה',
        description: 'מסמכים ותנועות מוצאים זה את זה. מה שלא בטוח מסומן לבדיקה.',
      },
      {
        icon: Workflow,
        title: 'סידור בלחיצה',
        description:
          'עמלות בנק ממוזגות להעברות שלהן וחשבוניות לתשלומים שמזכירים אותן, כהצעות שאתם מאשרים.',
        isNew: true,
      },
      {
        icon: MessagesSquare,
        title: 'דיונים על כל דבר',
        description:
          'פותחים נושא על תנועה, מסמך או העברה. מתייגים עמית, סוגרים, ומסננים לפי מה שפתוח.',
        isNew: true,
      },
      {
        icon: ClipboardCheck,
        title: 'ביקורת שנתית, שלב אחרי שלב',
        description: 'סוף שנה מודרך: הגדרות החברה, בדיקות, תבניות עבודה, ואז תבניות סופיות נעולות.',
        isNew: true,
      },
      {
        icon: GitCompareArrows,
        title: 'דוחות שזוכרים',
        description:
          'בונים דוח, שומרים כתבנית, מצלמים מצב, ורואים בדיוק מה השתנה מאז שרואה החשבון אישר.',
        isNew: true,
      },
      {
        icon: CandlestickChart,
        title: 'ניירות ערך',
        description: 'אחזקות, רווחי הון בשיטת FIFO, שווי הוגן לסוף שנה והדוח החצי־שנתי.',
        isNew: true,
      },
      {
        icon: PiggyBank,
        title: 'פיקדונות ופחת',
        description: 'פיקדונות עם אירועי המס שלהם על ציר זמן. נכסים עם מימושים ועלות במטבע חוץ.',
        isNew: true,
      },
      {
        icon: Calculator,
        title: 'מע״מ חודשי, סגור',
        description: 'קובץ PCN874 נבנה מעצמו כשהמסמכים מגיעים. מתקנים מה שסומן, מאמתים ונועלים.',
      },
      {
        icon: Coins,
        title: 'מטבע חוץ וקריפטו',
        description: 'שער יציג ושער בנק זה לצד זה, שערוך לסוף שנה והצמדה למדד מהלמ״ס.',
      },
      {
        icon: Handshake,
        title: 'לקוחות וספקים',
        description: 'חוזים, חיוב חוזר והפקה בחשבונית ירוקה, כשמספרי ההקצאה מטופלים בשבילכם.',
      },
      {
        icon: Building2,
        title: 'ריבוי עסקים',
        description: 'כמה עסקים בסביבה אחת, לכל אחד יומן ודיווחים משלו.',
      },
    ],
    chips: [
      'קריאת מסמכים ב־AI',
      'יומן קליטת מיילים',
      'אישורי רואה חשבון',
      'נעילת יומן',
      'ולידציית יומן',
      'סיווג לקודי מס הכנסה',
      'נסיעות עסקיות',
      'דיבידנדים וניכוי במקור',
      'איתור ברשם החברות',
      'ייצוא CSV ואקסל',
    ],
  },
  compliance: {
    heading: {
      eyebrow: 'מותאם לישראל, עד רמת הפסיק',
      title: 'רגולציה היא לא תוסף. היא הבסיס.',
      description:
        'Accounter מדבר את שפת רשות המסים. כל אחד מאלה יוצא מהספרים שלכם, בפורמט שהרשות מגדירה.',
    },
    columns: { code: 'טופס או קובץ', what: 'מה Accounter עושה' },
    rows: [
      {
        code: 'PCN874',
        title: 'קובץ הדיווח התקופתי למע״מ',
        description: 'נבנה מהחודש כפי שהוא, מאומת, ואז ננעל.',
      },
      {
        code: '6111',
        title: 'קידוד הדוחות הכספיים',
        description: 'נוצר, מפוענח ומאומת, עם קידוד עברית תקין.',
      },
      {
        code: 'קובץ אחיד',
        title: 'מבנה אחיד',
        description: 'INI.TXT ו־BKMVDATA.TXT לפי מפרט שע״ם 1.31.',
      },
      {
        code: '1214',
        title: 'הדוח השנתי לחברה',
        description: 'עורך לטופס, והקובץ שהרשות מקבלת.',
        isNew: true,
      },
      {
        code: '973 · 901א',
        title: 'טופסי הטבות מס',
        description: 'למפעל מועדף ולמפעל טכנולוגי, מתוך מסלולי ההטבות שלכם.',
        isNew: true,
      },
      {
        code: '1342',
        title: 'טופס הפחת',
        description: 'לאורך שנים, להדפסה או כגיליון.',
        isNew: true,
      },
      {
        code: '102 · 126',
        title: 'דיווחי ניכויים של מעסיק',
        description: 'חודשי ושנתי, מתוך ריצות השכר.',
        isNew: true,
      },
      {
        code: '101 · 106',
        title: 'טופסי עובד',
        description: 'כרטיס העובד והאישור השנתי, כקובצי PDF.',
        isNew: true,
      },
      {
        code: 'מס״ב',
        title: 'זיכויים במס״ב',
        description: 'הקובץ שהבנק מקבל למשכורות ולספקים.',
        isNew: true,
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
  integrations: {
    heading: {
      eyebrow: 'אינטגרציות',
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
  roadmap: {
    heading: {
      eyebrow: 'מה בדרך',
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
  openSource: {
    heading: {
      eyebrow: 'תשתית פתוחה',
      title: 'תוכנה שאפשר לסמוך עליה עשרות שנים',
      description:
        'הספרים שלכם צריכים לשרוד כל ספק. הריצו את Accounter בעצמכם, קראו כל שורה, הרחיבו אותו, או תנו לנו להריץ בשבילכם.',
    },
    cards: [
      {
        id: 'repo',
        title: 'קוד פתוח, באמת',
        description:
          'כל הפלטפורמה פתוחה: מנוע היומן, הקריאה מהבנקים, מחוללי הדוחות והממשק. לא open-core ולא גרסת ניסיון.',
      },
      {
        id: 'api',
        title: 'API קודם כול',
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
  footer: {
    title: 'מפסיקים לנהל ספרים ביד',
    description: 'ספרו לנו על העסק שלכם ונקים סביבת עבודה לכם ולרואה החשבון שלכם.',
    requestAccess: 'בקשת גישה',
    maintainedBy: 'מנוהל על ידי',
  },
};

export const CONTENT: Record<LandingLang, LandingContent> = { en: EN, he: HE };
