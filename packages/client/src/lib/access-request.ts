/**
 * The request a company sends to get a workspace, by email.
 *
 * Accounter's hosted service is opened by invitation. A request is sent from the app, by a
 * signed-in person on the screen they land on with no workspace (`WorkspaceRequestSection`), and
 * stored there. The email below is the other way: the landing page links to it for a visitor who
 * has not signed in, with the same questions already written into the message, and the screen with
 * the form names the address. What the answer needs is what creating a workspace needs.
 *
 * `accounter.tax` runs Cloudflare Email Routing for the per-business inboxes, so an alias on the
 * same zone is the cheapest destination to keep working.
 */
export const ACCESS_REQUEST_EMAIL = 'hello@accounter.tax';

type RequestTemplate = {
  subject: string;
  /** One question per line, each ending where the answer is typed. */
  company: string;
  companyNumber: string;
  signInEmail: string;
  banks: string;
  accountant: string;
  other: string;
};

const TEMPLATES: Record<'en' | 'he', RequestTemplate> = {
  en: {
    subject: 'Accounter access request',
    company: 'Company name:',
    companyNumber: 'Company number:',
    signInEmail: 'Email address I will sign in with:',
    banks: 'Banks and cards the company uses:',
    accountant: 'Our accountant (optional):',
    other: 'Anything else:',
  },
  he: {
    subject: 'בקשת גישה ל־Accounter',
    company: 'שם החברה:',
    companyNumber: 'מספר חברה (ח.פ.):',
    signInEmail: 'כתובת המייל שאיתה אתחבר:',
    banks: 'הבנקים וכרטיסי האשראי של החברה:',
    accountant: 'רואה החשבון שלנו (לא חובה):',
    other: 'משהו נוסף:',
  },
};

/** The message's lines, for a page that shows what to write to someone with no mail program. */
export function accessRequestLines(lang: 'en' | 'he', signInEmail?: string): string[] {
  const template = TEMPLATES[lang];
  return [
    template.company,
    template.companyNumber,
    signInEmail ? `${template.signInEmail} ${signInEmail}` : template.signInEmail,
    template.banks,
    template.accountant,
    template.other,
  ];
}

/**
 * A `mailto:` link that opens the request ready to fill in. `signInEmail` is the address of a
 * person who already signed in: it is the one an invitation has to be sent to.
 */
export function accessRequestMailto(lang: 'en' | 'he', signInEmail?: string): string {
  const subject = encodeURIComponent(TEMPLATES[lang].subject);
  // A line break in a mailto body is CRLF, percent-encoded (RFC 6068).
  const body = accessRequestLines(lang, signInEmail).map(encodeURIComponent).join('%0D%0A');
  return `mailto:${ACCESS_REQUEST_EMAIL}?subject=${subject}&body=${body}`;
}
