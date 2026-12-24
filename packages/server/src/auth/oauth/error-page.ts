const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, character => `&#${character.charCodeAt(0)};`);

/**
 * What a person sees when an app sent them here with a request that cannot be answered: there is no
 * safe address to send them back to. The API has no other page, so this one stands on its own.
 */
export function oauthErrorPage(error: { error: string; error_description?: string }): string {
  const isUnknownApp = error.error === 'invalid_client';
  const advice = isUnknownApp
    ? {
        en: 'Accounter does not know this app any more. Remove the connection in the app and add it again.',
        he: 'Accounter כבר לא מכיר את האפליקציה הזו. הסירו את החיבור באפליקציה והוסיפו אותו מחדש.',
      }
    : {
        en: 'The request is not valid or has expired. Go back to the app and connect again.',
        he: 'הבקשה אינה תקינה או שפג תוקפה. חזרו לאפליקציה והתחברו שוב.',
      };
  const detail = [error.error, error.error_description].filter(Boolean).join(': ');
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

/** For the page above: nothing may load, run or frame. */
export const ERROR_PAGE_CSP =
  "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
