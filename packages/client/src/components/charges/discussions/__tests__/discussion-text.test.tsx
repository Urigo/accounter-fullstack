import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { tokenizeDiscussionText } from '../discussion-text-tokens.js';
import { DiscussionText } from '../discussion-text.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const APP = 'https://app.example.com';
const CHARGE_ID = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
const USER_ID = '0193a1b2-0000-7000-8000-000000000001';

const tokenize = (text: string) => tokenizeDiscussionText(text, APP);

describe('tokenizeDiscussionText', () => {
  it('keeps plain text as one text token, line breaks included', () => {
    expect(tokenize('Is this the March invoice?\nPlease check.')).toEqual([
      { kind: 'text', text: 'Is this the March invoice?\nPlease check.' },
    ]);
  });

  it('returns nothing for empty text', () => {
    expect(tokenize('')).toEqual([]);
  });

  it('makes a bare web address a link, without the punctuation that ends the sentence', () => {
    expect(tokenize('See https://example.com/terms?id=4#top.')).toEqual([
      { kind: 'text', text: 'See ' },
      {
        kind: 'link',
        text: 'https://example.com/terms?id=4#top',
        href: 'https://example.com/terms?id=4#top',
      },
      { kind: 'text', text: '.' },
    ]);
  });

  it('leaves out a closing parenthesis the address did not open', () => {
    expect(tokenize('(see http://example.com/a)')).toEqual([
      { kind: 'text', text: '(see ' },
      { kind: 'link', text: 'http://example.com/a', href: 'http://example.com/a' },
      { kind: 'text', text: ')' },
    ]);
  });

  it('keeps a parenthesis that belongs to the address', () => {
    expect(tokenize('https://example.com/wiki/Tax_(Israel)')).toEqual([
      {
        kind: 'link',
        text: 'https://example.com/wiki/Tax_(Israel)',
        href: 'https://example.com/wiki/Tax_(Israel)',
      },
    ]);
  });

  it('makes a link with its own text', () => {
    expect(tokenize('Signed [the contract](https://example.com/contract.pdf) today')).toEqual([
      { kind: 'text', text: 'Signed ' },
      { kind: 'link', text: 'the contract', href: 'https://example.com/contract.pdf' },
      { kind: 'text', text: ' today' },
    ]);
  });

  it('makes the address of a charge page of the app a charge link', () => {
    expect(tokenize(`Same as ${APP}/charges/${CHARGE_ID}, I think`)).toEqual([
      { kind: 'text', text: 'Same as ' },
      { kind: 'charge', text: `${APP}/charges/${CHARGE_ID}`, chargeId: CHARGE_ID },
      { kind: 'text', text: ', I think' },
    ]);
  });

  it('makes a link with its own text to a charge of the app a charge link, address or path', () => {
    expect(tokenize(`[last month](${APP}/charges/${CHARGE_ID.toUpperCase()}/)`)).toEqual([
      { kind: 'charge', text: 'last month', chargeId: CHARGE_ID },
    ]);
    expect(tokenize(`[last month](/charges/${CHARGE_ID})`)).toEqual([
      { kind: 'charge', text: 'last month', chargeId: CHARGE_ID },
    ]);
  });

  it('keeps a charge address of another site, or another page of the app, a web link', () => {
    expect(tokenize(`https://other.example.com/charges/${CHARGE_ID}`)).toEqual([
      {
        kind: 'link',
        text: `https://other.example.com/charges/${CHARGE_ID}`,
        href: `https://other.example.com/charges/${CHARGE_ID}`,
      },
    ]);
    expect(tokenize(`${APP}/documents`)).toEqual([
      { kind: 'link', text: `${APP}/documents`, href: `${APP}/documents` },
    ]);
  });

  it('keeps a bare charge path text: only a link may point at a path', () => {
    expect(tokenize(`/charges/${CHARGE_ID}`)).toEqual([
      { kind: 'text', text: `/charges/${CHARGE_ID}` },
    ]);
  });

  it.each([
    'javascript:alert(1)',
    'JavaScript:alert(document.cookie)',
    'data:text/html,hi',
    'vbscript:msgbox',
    'mailto:someone@example.com',
    'ftp://example.com/file',
    'file:///etc/passwd',
    '//example.com/x',
    '/documents',
    'example.com',
  ])('keeps a link to %s text, as written', target => {
    const text = `[click me](${target})`;
    expect(tokenize(text)).toEqual([{ kind: 'text', text }]);
  });

  it('does not make a bare address of another scheme a link', () => {
    expect(tokenize('run javascript:alert(1) or ftp://example.com')).toEqual([
      { kind: 'text', text: 'run javascript:alert(1) or ftp://example.com' },
    ]);
  });

  it('keeps an address that does not parse text', () => {
    expect(tokenize('http://[bad host')).toEqual([{ kind: 'text', text: 'http://[bad host' }]);
    expect(tokenize('[x](https://)')).toEqual([{ kind: 'text', text: '[x](https://)' }]);
  });

  it('makes a mention token a mention, with its name and lower-case id', () => {
    expect(tokenize(`Thanks @[Member One](user:${USER_ID.toUpperCase()})!`)).toEqual([
      { kind: 'text', text: 'Thanks ' },
      { kind: 'mention', name: 'Member One', userId: USER_ID },
      { kind: 'text', text: '!' },
    ]);
  });

  it('keeps what only looks like a mention text', () => {
    for (const text of [
      `[Member One](user:${USER_ID})`,
      `@[Member One](${USER_ID})`,
      '@[Member One](user:1234)',
      `@[ ](user:${USER_ID})`,
      '@Member',
    ]) {
      expect(tokenize(text)).toEqual([{ kind: 'text', text }]);
    }
  });

  it('reads every form in one message, in order', () => {
    const text = `@[Member One](user:${USER_ID}) see [the receipt](https://example.com/r) and ${APP}/charges/${CHARGE_ID}`;
    expect(tokenize(text).map(token => token.kind)).toEqual([
      'mention',
      'text',
      'link',
      'text',
      'charge',
    ]);
  });
});

describe('DiscussionText', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const render = (text: string): void =>
    act(() =>
      root.render(
        <MemoryRouter>
          <DiscussionText text={text} appOrigin={APP} />
        </MemoryRouter>,
      ),
    );

  it('opens a web link in a new tab, without access to this page', () => {
    render('[the contract](https://example.com/contract.pdf)');
    const link = container.querySelector('a')!;
    expect(link.textContent).toBe('the contract');
    expect(link.getAttribute('href')).toBe('https://example.com/contract.pdf');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
  });

  it('opens a charge link inside the app', () => {
    render(`[last month](${APP}/charges/${CHARGE_ID})`);
    const link = container.querySelector('a')!;
    expect(link.textContent).toBe('last month');
    expect(link.getAttribute('href')).toBe(`/charges/${CHARGE_ID}`);
    expect(link.getAttribute('target')).toBeNull();
  });

  it('shows a mention as @ and the name', () => {
    render(`Ask @[Member One](user:${USER_ID})`);
    const mention = container.querySelector('[data-mention]')!;
    expect(mention.textContent).toBe('@Member One');
    expect(mention.getAttribute('data-mention')).toBe(USER_ID);
    expect(container.textContent).toBe('Ask @Member One');
  });

  it('never renders a javascript: link, and never parses the text as HTML', () => {
    render('[click](javascript:alert(1)) <b>bold</b> <img src=x onerror=alert(1)>');
    expect(container.querySelector('a')).toBeNull();
    expect(container.querySelector('b')).toBeNull();
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toBe(
      '[click](javascript:alert(1)) <b>bold</b> <img src=x onerror=alert(1)>',
    );
  });
});
