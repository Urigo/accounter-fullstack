// @vitest-environment happy-dom

import { act } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ACCESS_REQUEST_EMAIL } from '../../../lib/access-request.js';
import { renderWithRouter } from '../../../test-utils/render-with-router.js';
import { LandingPage } from '../index.js';
import { CONTENT } from '../landing-content.js';
import { LANDING_SEO, landingLangOfPath, type LandingLang } from '../landing-seo.js';

const { loginWithRedirectMock, setThemeMock, themeMock } = vi.hoisted(() => ({
  loginWithRedirectMock: vi.fn((_options?: { authorizationParams?: { screen_hint?: string } }) =>
    Promise.resolve(),
  ),
  setThemeMock: vi.fn(),
  themeMock: { resolvedTheme: 'light' },
}));

vi.mock('@auth0/auth0-react', () => ({
  useAuth0: () => ({ loginWithRedirect: loginWithRedirectMock }),
}));

vi.mock('next-themes', () => ({
  useTheme: () => ({ resolvedTheme: themeMock.resolvedTheme, setTheme: setThemeMock }),
}));

const ADDRESS: Record<LandingLang, string> = { he: '/', en: '/en' };

function open(lang: LandingLang): HTMLDivElement {
  return renderWithRouter(<LandingPage />, { initialEntries: [ADDRESS[lang]] }).container;
}

/** The shape of a value with its text taken out: keys, and how many items each list has. */
function shapeOf(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(shapeOf);
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, key === 'dir' ? 'dir' : shapeOf(item)]),
    );
  }
  return typeof value;
}

describe('landingLangOfPath', () => {
  it('reads the language from the address, a trailing slash ignored', () => {
    expect(landingLangOfPath('/')).toBe('he');
    expect(landingLangOfPath('')).toBe('he');
    expect(landingLangOfPath('/en')).toBe('en');
    expect(landingLangOfPath('/en/')).toBe('en');
  });

  it('knows no other address', () => {
    expect(landingLangOfPath('/english')).toBeNull();
    expect(landingLangOfPath('/en/pricing')).toBeNull();
    expect(landingLangOfPath('/charges')).toBeNull();
  });
});

describe('the landing content', () => {
  it('says the same things in both languages: every key, and every list as long', () => {
    expect(shapeOf(CONTENT.he)).toEqual(shapeOf(CONTENT.en));
    expect(LANDING_SEO.he.faq).toHaveLength(LANDING_SEO.en.faq.length);
  });
});

describe.each(['he', 'en'] as const)('LandingPage in %s', lang => {
  beforeEach(() => {
    vi.clearAllMocks();
    themeMock.resolvedTheme = 'light';
    document.documentElement.lang = 'en';
    document.documentElement.dir = 'ltr';
    document.title = 'Accounter';
  });

  it('is the page of its address: language, direction, title and one headline', () => {
    const container = open(lang);

    expect(document.documentElement.lang).toBe(lang);
    expect(document.documentElement.dir).toBe(LANDING_SEO[lang].dir);
    expect(document.title).toBe(LANDING_SEO[lang].title);
    expect(container.firstElementChild?.getAttribute('dir')).toBe(LANDING_SEO[lang].dir);
    const headlines = container.querySelectorAll('h1');
    expect(headlines).toHaveLength(1);
    expect(headlines[0].textContent).toBe(CONTENT[lang].hero.title);
  });

  it('gives the document back to the app when it is left', () => {
    const { unmount } = renderWithRouter(<LandingPage />, { initialEntries: [ADDRESS[lang]] });
    unmount();

    expect(document.documentElement.lang).toBe('en');
    expect(document.documentElement.dir).toBe('ltr');
  });

  it('has the section every link on the page points at', () => {
    const container = open(lang);
    const targets = [...container.querySelectorAll<HTMLAnchorElement>('a[href^="#"]')].map(link =>
      link.getAttribute('href')!.slice(1),
    );

    expect(targets).toEqual(expect.arrayContaining(['get-started', 'how-it-works', 'faq']));
    for (const id of new Set(targets)) {
      expect(container.querySelector(`[id="${id}"]`), `#${id}`).not.toBeNull();
    }
  });

  it('says how to get in: a login to send the request from, and the way in for the invited', () => {
    const container = open(lang);
    const access = container.querySelector('#get-started')!;

    expect(access.textContent).toContain(CONTENT[lang].access.company.title);
    expect(access.textContent).toContain(CONTENT[lang].access.invited.title);
    expect(access.textContent).toContain(CONTENT[lang].access.selfHost.title);

    // A company's request is sent from the app, so its way in starts with a login of their own.
    const createLogin = [...access.querySelectorAll('button')].find(
      button => button.textContent === CONTENT[lang].access.company.action,
    );
    act(() => createLogin?.click());
    expect(loginWithRedirectMock).toHaveBeenCalledTimes(1);
    expect(loginWithRedirectMock.mock.calls[0][0]?.authorizationParams?.screen_hint).toBe('signup');

    // Someone invited already has a login, or makes one on the way: no sign-up form for them.
    const login = [...access.querySelectorAll('button')].find(
      button => button.textContent === CONTENT[lang].access.invited.action,
    );
    act(() => login?.click());
    expect(loginWithRedirectMock).toHaveBeenCalledTimes(2);
    expect(
      loginWithRedirectMock.mock.calls[1][0]?.authorizationParams?.screen_hint,
    ).toBeUndefined();
  });

  it('keeps the request by email for a visitor who has not signed in', () => {
    const container = open(lang);
    const access = container.querySelector('#get-started')!;
    const request = access.querySelector<HTMLAnchorElement>('a[href^="mailto:"]');

    // Already addressed, with the questions written in.
    expect(request?.getAttribute('href')).toContain(`mailto:${ACCESS_REQUEST_EMAIL}?subject=`);
    // The address is on the page too, for a visitor whose browser opens no mail program.
    expect(access.textContent).toContain(ACCESS_REQUEST_EMAIL);
  });

  it('links to the other language as a page of its own', () => {
    const container = open(lang);
    const other = lang === 'he' ? 'en' : 'he';
    const link = container.querySelector<HTMLAnchorElement>(`nav a[hreflang="${other}"]`);

    expect(link?.getAttribute('href')).toBe(ADDRESS[other]);
  });

  it('switches the theme from the one that is showing', () => {
    const container = open(lang);
    const toDark = container.querySelector<HTMLButtonElement>(
      `button[aria-label="${CONTENT[lang].nav.themeToDark}"]`,
    );
    act(() => toDark?.click());
    expect(setThemeMock).toHaveBeenLastCalledWith('dark');
  });

  it('offers the light theme when the dark one is showing', () => {
    themeMock.resolvedTheme = 'dark';
    const container = open(lang);
    const toLight = container.querySelector<HTMLButtonElement>(
      `button[aria-label="${CONTENT[lang].nav.themeToLight}"]`,
    );
    act(() => toLight?.click());
    expect(setThemeMock).toHaveBeenLastCalledWith('light');
  });

  it('shows the questions a search engine is given, word for word', () => {
    const container = open(lang);
    const shown = [...container.querySelectorAll('#faq details')].map(entry => ({
      question: entry.querySelector('summary')?.textContent?.trim(),
      answer: entry.querySelector('summary')?.nextElementSibling?.textContent?.trim(),
    }));

    expect(shown).toEqual(LANDING_SEO[lang].faq);
  });

  it('marks its drawn examples as examples', () => {
    const container = open(lang);
    const captions = [...container.querySelectorAll('figcaption')].map(
      caption => caption.textContent ?? '',
    );

    expect(captions.length).toBeGreaterThanOrEqual(3);
    for (const caption of captions) {
      expect(caption).toContain(CONTENT[lang].exampleNote);
    }
  });
});

describe('what a search result shows', () => {
  it.each(['he', 'en'] as const)('fits the %s description in a result without cutting it', lang => {
    expect(LANDING_SEO[lang].description.length).toBeLessThanOrEqual(162);
    expect(LANDING_SEO[lang].title.startsWith('Accounter')).toBe(true);
  });
});
