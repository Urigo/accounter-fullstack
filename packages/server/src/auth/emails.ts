/** An email in both of the app's languages: we rarely know which one the reader prefers. */
export type EmailMessage = { to: string; subject: string; text: string; html: string };

type EmailBody = { paragraphs: string[]; button?: string; footnote?: string };

const HTML_ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, char => HTML_ENTITIES[char]);

function htmlSection(body: EmailBody, link: string | undefined, language: 'en' | 'he'): string {
  const [dir, align] = language === 'he' ? ['rtl', 'right'] : ['ltr', 'left'];
  return [
    `<div dir="${dir}" lang="${language}" style="text-align:${align};padding:16px 0">`,
    ...body.paragraphs.map(text => `<p style="margin:0 0 16px">${escapeHtml(text)}</p>`),
    ...(link && body.button
      ? [
          `<p style="margin:0 0 16px"><a href="${escapeHtml(link)}" style="display:inline-block;background:#18181b;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:8px">${escapeHtml(body.button)}</a></p>`,
        ]
      : []),
    ...(body.footnote
      ? [`<p style="margin:0;color:#71717a;font-size:13px">${escapeHtml(body.footnote)}</p>`]
      : []),
    '</div>',
  ].join('\n');
}

function textSection(body: EmailBody, link: string | undefined): string {
  return [
    ...body.paragraphs,
    ...(link && body.button ? [`${body.button}:\n${link}`] : []),
    ...(body.footnote ? [body.footnote] : []),
  ].join('\n\n');
}

function compose(params: {
  to: string;
  subject: string;
  link?: string;
  en: EmailBody;
  he: EmailBody;
}): EmailMessage {
  const { to, subject, link, en, he } = params;
  return {
    to,
    subject,
    text: `${textSection(en, link)}\n\n----\n\n${textSection(he, link)}\n`,
    html: [
      '<div style="font-family:system-ui,-apple-system,Segoe UI,Arial,sans-serif;font-size:15px;line-height:1.5;color:#18181b;max-width:520px;margin:0 auto">',
      htmlSection(en, link, 'en'),
      '<hr style="border:0;border-top:1px solid #e4e4e7">',
      htmlSection(he, link, 'he'),
      '</div>',
    ].join('\n'),
  };
}

export function signInLinkEmail(params: {
  to: string;
  link: string;
  minutes: number;
}): EmailMessage {
  const { to, link, minutes } = params;
  return compose({
    to,
    subject: 'Sign in to Accounter · כניסה ל-Accounter',
    link,
    en: {
      paragraphs: [`Use this link to sign in to Accounter as ${to}.`],
      button: 'Sign in',
      footnote: `It works once, for ${minutes} minutes. If you did not ask for it, ignore this email: nobody can sign in without the link.`,
    },
    he: {
      paragraphs: [`הקישור הזה מכניס אותך ל-Accounter בתור ${to}.`],
      button: 'כניסה',
      footnote: `הוא עובד פעם אחת, במשך ${minutes} דקות. אם לא ביקשת אותו, אפשר להתעלם מהמייל: בלי הקישור אי אפשר להיכנס.`,
    },
  });
}

/** For a Google account whose address Google does not vouch for: the mailbox has to confirm it. */
export function confirmGoogleEmail(params: {
  to: string;
  link: string;
  minutes: number;
}): EmailMessage {
  const { to, link, minutes } = params;
  return compose({
    to,
    subject: 'Confirm your email address · אימות כתובת המייל',
    link,
    en: {
      paragraphs: [
        `Someone signed in to Accounter with a Google account that uses ${to}. If it was you, open this link in the same browser to confirm that the address is yours.`,
      ],
      button: 'Confirm and sign in',
      footnote: `The link works once, for ${minutes} minutes. If it was not you, ignore this email and the Google account gets no access.`,
    },
    he: {
      paragraphs: [
        `התקבלה כניסה ל-Accounter עם חשבון Google שמשתמש בכתובת ${to}. אם זה היה ביוזמתך, צריך לפתוח את הקישור באותו דפדפן כדי לאשר שהכתובת שלך.`,
      ],
      button: 'אישור וכניסה',
      footnote: `הקישור עובד פעם אחת, במשך ${minutes} דקות. אם זה לא היה ביוזמתך, אפשר להתעלם מהמייל, וחשבון ה-Google לא יקבל גישה.`,
    },
  });
}

/** For someone adding this address to the account they are signed in to. */
export function addEmailAddressEmail(params: {
  to: string;
  link: string;
  minutes: number;
}): EmailMessage {
  const { to, link, minutes } = params;
  return compose({
    to,
    subject: 'Add this address to your Accounter account · הוספת הכתובת לחשבון Accounter',
    link,
    en: {
      paragraphs: [
        `Open this link in the browser where you are signed in to Accounter, to sign in with ${to} from now on.`,
      ],
      button: 'Add this address',
      footnote: `It works once, for ${minutes} minutes. If you did not ask for it, ignore this email.`,
    },
    he: {
      paragraphs: [
        `כדי להיכנס מעכשיו גם עם ${to}, צריך לפתוח את הקישור בדפדפן שבו החשבון שלך ב-Accounter כבר פתוח.`,
      ],
      button: 'הוספת הכתובת',
      footnote: `הוא עובד פעם אחת, במשך ${minutes} דקות. אם לא ביקשת אותו, אפשר להתעלם מהמייל.`,
    },
  });
}

export function invitationEmail(params: {
  to: string;
  businessName: string | null;
  link: string;
  days: number;
}): EmailMessage {
  const { to, businessName, link, days } = params;
  return compose({
    to,
    subject: businessName
      ? `${businessName} invited you to Accounter · הזמנה ל-Accounter`
      : 'You are invited to Accounter · הזמנה ל-Accounter',
    link,
    en: {
      paragraphs: [
        businessName
          ? `${businessName} invited you to work with it in Accounter.`
          : 'You were invited to work with a business in Accounter.',
        `Sign in as ${to} to accept.`,
      ],
      button: 'Accept the invitation',
      footnote: `The invitation is open for ${days} days.`,
    },
    he: {
      paragraphs: [
        businessName
          ? `קיבלת הזמנה לעבוד עם ${businessName} ב-Accounter.`
          : 'קיבלת הזמנה לעבוד עם עסק ב-Accounter.',
        `כדי לקבל אותה צריך להיכנס בתור ${to}.`,
      ],
      button: 'קבלת ההזמנה',
      footnote: `ההזמנה פתוחה למשך ${days} ימים.`,
    },
  });
}

/** What to say about the authenticator app of an account, in both languages. */
const APP_CHANGES = {
  added: {
    subject: 'Signing in to Accounter now takes a code · הכניסה ל-Accounter דורשת עכשיו קוד',
    en: 'From now on, signing in to your Accounter account also takes a code from your authenticator app. Every other browser was signed out.',
    he: 'מעכשיו הכניסה לחשבון Accounter שלך דורשת גם קוד מאפליקציית האימות. החשבון נותק בכל שאר הדפדפנים.',
  },
  replaced: {
    subject: 'Your authenticator app was replaced · אפליקציית האימות שלך הוחלפה',
    en: 'Another authenticator app now makes the codes for your Accounter account. The earlier app and the earlier recovery codes no longer work, and every other browser was signed out.',
    he: 'אפליקציית אימות אחרת יוצרת עכשיו את הקודים לחשבון Accounter שלך. האפליקציה הקודמת וקודי השחזור הקודמים כבר לא עובדים, והחשבון נותק בכל שאר הדפדפנים.',
  },
  removed: {
    subject: 'Signing in to Accounter no longer takes a code · הכניסה ל-Accounter כבר לא דורשת קוד',
    en: 'Signing in to your Accounter account no longer takes a code from your authenticator app.',
    he: 'הכניסה לחשבון Accounter שלך כבר לא דורשת קוד מאפליקציית האימות.',
  },
};

/** Tells the owner of an account that the codes it takes to sign in to it have changed. */
export function authenticatorAppChangedEmail(params: {
  to: string;
  change: keyof typeof APP_CHANGES;
  accountUrl: string;
}): EmailMessage {
  const { to, change, accountUrl } = params;
  const { subject, en, he } = APP_CHANGES[change];
  return accountNotice({ to, subject, accountUrl, en, he });
}

/** Tells the owner of an account that somebody has made new recovery codes for it. */
export function recoveryCodesCreatedEmail(params: {
  to: string;
  accountUrl: string;
}): EmailMessage {
  return accountNotice({
    ...params,
    subject: 'New recovery codes for Accounter · קודי שחזור חדשים ל-Accounter',
    en: 'New recovery codes were made for your Accounter account. The earlier ones no longer work.',
    he: 'נוצרו קודי שחזור חדשים לחשבון Accounter שלך. הקודמים כבר לא עובדים.',
  });
}

/** Tells the owner of an account that the ways to sign in to it changed. */
export function signInMethodsChangedEmail(params: {
  to: string;
  change: 'added' | 'removed';
  method: { en: string; he: string };
  accountUrl: string;
}): EmailMessage {
  const { to, change, method, accountUrl } = params;
  const added = change === 'added';
  return accountNotice({
    to,
    subject: added
      ? 'New way to sign in to Accounter · דרך כניסה חדשה ל-Accounter'
      : 'A way to sign in to Accounter was removed · הוסרה דרך כניסה ל-Accounter',
    accountUrl,
    en: added
      ? `From now on, ${method.en} signs in to your Accounter account.`
      : `${method.en} no longer signs in to your Accounter account.`,
    he: added
      ? `מעכשיו אפשר להיכנס לחשבון Accounter שלך גם עם ${method.he}.`
      : `כבר אי אפשר להיכנס לחשבון Accounter שלך עם ${method.he}.`,
  });
}

/** Something that changed in an account, and what its owner does when it was not them. */
function accountNotice(params: {
  to: string;
  subject: string;
  accountUrl: string;
  en: string;
  he: string;
}): EmailMessage {
  const { to, subject, accountUrl, en, he } = params;
  return compose({
    to,
    subject,
    link: accountUrl,
    en: {
      paragraphs: [en, 'If you did not do this, check your account now.'],
      button: 'Open your account',
    },
    he: {
      paragraphs: [he, 'אם זה לא היה ביוזמתך, כדאי לבדוק את החשבון עכשיו.'],
      button: 'פתיחת החשבון',
    },
  });
}
