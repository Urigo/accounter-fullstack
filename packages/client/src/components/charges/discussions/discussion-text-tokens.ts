/**
 * The text of a discussion message, split into what it shows (design §4): plain text, web links,
 * links to a charge of the app, and mentions of members. Nothing here produces HTML; the pieces
 * are rendered as React elements by `DiscussionText`.
 *
 * - `https://example.com/x`: a web link, shown as written.
 * - `[the contract](https://example.com/x)`: a web link with its own text.
 * - The address of a charge page of this app (`<app origin>/charges/<uuid>`), bare or as a link's
 *   target, and `/charges/<uuid>` as a link's target: a link that opens the charge in the app.
 * - `@[Name](user:<uuid>)`: a mention, shown as "@Name".
 *
 * Only `http:` and `https:` addresses become links. Anything else (`javascript:`, `data:`,
 * `mailto:`, an address that does not parse) stays text, exactly as written.
 */
export type DiscussionTextToken =
  | { kind: 'text'; text: string }
  | { kind: 'link'; text: string; href: string }
  | { kind: 'charge'; text: string; chargeId: string }
  | { kind: 'mention'; name: string; userId: string };

const UUID = String.raw`[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}`;

/**
 * One pattern with an alternative per form, tried in this order at each position. The mention
 * form is the server's (`mentions.helper.ts`): a name is one line with no square brackets.
 */
const TOKEN = new RegExp(
  [
    // 1: mention name, 2: user id
    String.raw`@\[([^\n\r[\]]+)\]\(user:(${UUID})\)`,
    // 3: link text, 4: link target
    String.raw`\[([^\n\r[\]]+)\]\(([^\s()]+)\)`,
    // 5: a bare web address
    String.raw`(https?:\/\/[^\s<>]+)`,
  ].join('|'),
  'gi',
);

const CHARGE_PATH = new RegExp(`^/charges/(${UUID})/?$`, 'i');

/** Characters that end a sentence rather than an address, when they end a bare address. */
const TRAILING_PUNCTUATION = /[!"',.:;?]+$/;

type Target = { chargeId: string } | { href: string };

/**
 * Where a link's target leads: a charge of this app, a web page, or nowhere (null: it stays
 * text). `allowPath` accepts a bare `/charges/<uuid>` path, which only a link's target may be.
 */
function resolveTarget(target: string, appOrigin: string, allowPath: boolean): Target | null {
  if (allowPath) {
    const path = CHARGE_PATH.exec(target);
    if (path) {
      return { chargeId: path[1]!.toLowerCase() };
    }
  }
  let url: URL;
  try {
    url = new URL(target);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return null;
  }
  if (url.origin === appOrigin) {
    const path = CHARGE_PATH.exec(url.pathname);
    if (path) {
      return { chargeId: path[1]!.toLowerCase() };
    }
  }
  return { href: url.href };
}

/**
 * A bare address ends before the punctuation that follows it in a sentence, and before a closing
 * parenthesis it did not open ("(see https://example.com/x)").
 */
function trimBareAddress(address: string): string {
  let trimmed = address;
  for (;;) {
    const before = trimmed;
    trimmed = trimmed.replace(TRAILING_PUNCTUATION, '');
    if (trimmed.endsWith(')')) {
      const opened = trimmed.split('(').length - 1;
      const closed = trimmed.split(')').length - 1;
      if (closed > opened) {
        trimmed = trimmed.slice(0, -1);
      }
    }
    if (trimmed === before) {
      return trimmed;
    }
  }
}

/**
 * Splits a message's text into tokens. `appOrigin` is the origin the app is served from, which
 * tells a link to one of its charges from a link to another site.
 */
export function tokenizeDiscussionText(text: string, appOrigin: string): DiscussionTextToken[] {
  const tokens: DiscussionTextToken[] = [];
  const pushText = (value: string): void => {
    if (!value) {
      return;
    }
    const last = tokens.at(-1);
    if (last?.kind === 'text') {
      last.text += value;
    } else {
      tokens.push({ kind: 'text', text: value });
    }
  };
  const pushTarget = (shown: string, written: string, target: Target | null): void => {
    if (!target) {
      pushText(written);
    } else if ('chargeId' in target) {
      tokens.push({ kind: 'charge', text: shown, chargeId: target.chargeId });
    } else {
      tokens.push({ kind: 'link', text: shown, href: target.href });
    }
  };

  let position = 0;
  for (const match of text.matchAll(TOKEN)) {
    const [whole, mentionName, userId, linkText, linkTarget, bareAddress] = match;
    const start = match.index;
    pushText(text.slice(position, start));
    position = start + whole.length;

    if (mentionName !== undefined && userId !== undefined) {
      if (mentionName.trim()) {
        tokens.push({ kind: 'mention', name: mentionName, userId: userId.toLowerCase() });
      } else {
        pushText(whole);
      }
    } else if (linkText !== undefined && linkTarget !== undefined) {
      pushTarget(linkText, whole, resolveTarget(linkTarget, appOrigin, true));
    } else if (bareAddress !== undefined) {
      const address = trimBareAddress(bareAddress);
      // What the trim cut off is text again, after the link.
      position = start + address.length;
      pushTarget(address, address, resolveTarget(address, appOrigin, false));
    }
  }
  pushText(text.slice(position));
  return tokens;
}
