const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, character => `&#${character.charCodeAt(0)};`);

/** The code is of OAuth, or `rate_limited`. */
export type OAuthError = { error: string; error_description?: string };

type Advice = { en: string; he: string };

const UNKNOWN_APP: Advice = {
  en: 'Accounter does not know this app any more. Remove the connection in the app and add it again.',
  he: 'Accounter כבר לא מכיר את האפליקציה הזו. הסירו את החיבור באפליקציה והוסיפו אותו מחדש.',
};
const TOO_MANY: Advice = {
  en: 'There were too many attempts from here. Wait an hour, then go back to the app and connect again.',
  he: 'היו יותר מדי ניסיונות מכאן. המתינו שעה, ואז חזרו לאפליקציה והתחברו שוב.',
};
const OUR_FAULT: Advice = {
  en: 'Accounter has a problem right now. Wait a minute, then go back to the app and connect again.',
  he: 'יש כרגע תקלה ב-Accounter. המתינו דקה, ואז חזרו לאפליקציה והתחברו שוב.',
};
const NOT_VALID: Advice = {
  en: 'The request is not valid or has expired. Go back to the app and connect again.',
  he: 'הבקשה אינה תקינה או שפג תוקפה. חזרו לאפליקציה והתחברו שוב.',
};

const ADVICE = new Map([
  ['invalid_client', UNKNOWN_APP],
  ['rate_limited', TOO_MANY],
  ['server_error', OUR_FAULT],
  ['temporarily_unavailable', OUR_FAULT],
]);

/**
 * What a person sees when an app sent them here with a request that cannot be answered: nobody
 * checked that the app is a safe place to send them back to. The API has no other page, so this one
 * stands on its own.
 */
export function oauthErrorPage({ error, error_description }: OAuthError): string {
  const advice = ADVICE.get(error) ?? NOT_VALID;
  const detail = [error, error_description].filter(Boolean).join(': ');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Accounter</title>
<style>
body { font: 16px/1.5 system-ui, sans-serif; margin: 15vh auto 0; max-width: 28rem; padding: 0 1.5rem; }
h1 { font-size: 1.25rem; }
small { color: #666; }
</style>
</head>
<body>
<h1>Connecting did not work</h1>
<p>${advice.en}</p>
<div dir="rtl" lang="he">
<h1>החיבור לא הצליח</h1>
<p>${advice.he}</p>
</div>
<small>${escapeHtml(detail)}</small>
</body>
</html>
`;
}

/** For the page above: nothing may load, run, frame or keep it. */
export const ERROR_PAGE_HEADERS = {
  'Cache-Control': 'no-store',
  'Content-Type': 'text/html; charset=utf-8',
  'Content-Security-Policy':
    "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
};
