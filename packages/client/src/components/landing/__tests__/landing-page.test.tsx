// @vitest-environment happy-dom

import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { act } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ACCESS_REQUEST_EMAIL } from '../../../lib/access-request.js';
import { renderWithRouter } from '../../../test-utils/render-with-router.js';
import { LandingPage } from '../index.js';
import { CONTENT } from '../landing-content.js';
import {
  SCREEN_NAMES,
  SCREEN_SIZE,
  SCREEN_THEMES,
  SCREEN_VIEWPORT,
  SCREEN_WIDTHS,
  screenFileName,
  screenUrl,
} from '../landing-screens.js';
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
    const captions = [...container.querySelectorAll('figure:not([data-screen]) > figcaption')].map(
      caption => caption.textContent ?? '',
    );

    expect(captions.length).toBeGreaterThanOrEqual(3);
    for (const caption of captions) {
      expect(caption).toContain(CONTENT[lang].exampleNote);
    }
  });

  it('says of every figure what it is: a drawn example, or a screen of the demo company', () => {
    const container = open(lang);
    const figures = [...container.querySelectorAll('figure')];

    expect(figures.length).toBeGreaterThanOrEqual(3 + SCREEN_NAMES.length);
    for (const figure of figures) {
      const note = figure.hasAttribute('data-screen')
        ? CONTENT[lang].screenNote
        : CONTENT[lang].exampleNote;
      expect(figure.querySelector('figcaption')?.textContent).toContain(note);
    }
  });

  it('shows each screen of the app once, described in its own language', () => {
    const container = open(lang);
    const shown = [...container.querySelectorAll('figure[data-screen]')].map(figure => ({
      name: figure.getAttribute('data-screen'),
      alt: figure.querySelector('img')?.getAttribute('alt'),
      caption: figure.querySelector('figcaption')?.textContent,
    }));

    expect(shown.map(screen => screen.name).sort()).toEqual([...SCREEN_NAMES].sort());
    for (const screen of shown) {
      const { alt, caption } = CONTENT[lang].screens[screen.name as (typeof SCREEN_NAMES)[number]];
      expect(screen.alt).toBe(alt);
      expect(screen.caption).toContain(caption);
    }
  });

  it('puts the hero’s screen under the drawn example, and one in the tax forms and in payroll', () => {
    const container = open(lang);
    const sectionOf = (name: string): string | undefined =>
      container.querySelector(`figure[data-screen="${name}"]`)?.closest('section')?.id;

    expect(sectionOf('charges')).toBe('top');
    expect(sectionOf('vat-report')).toBe('compliance');
    expect(sectionOf('payroll')).toBe('payroll');
  });

  it.each(SCREEN_THEMES)('loads the %s pictures in that theme, sized, and only when reached', theme => {
    themeMock.resolvedTheme = theme;
    const container = open(lang);
    const images = [...container.querySelectorAll<HTMLImageElement>('figure[data-screen] img')];

    expect(images).toHaveLength(SCREEN_NAMES.length);
    for (const image of images) {
      const name = image.closest('figure')?.getAttribute('data-screen') as
        | (typeof SCREEN_NAMES)[number]
        | undefined;
      expect(name).toBeDefined();
      expect(image.getAttribute('src')).toBe(screenUrl(name!, lang, theme, SCREEN_WIDTHS[0]));
      expect(image.getAttribute('srcset')).toBe(
        SCREEN_WIDTHS.map(width => `${screenUrl(name!, lang, theme, width)} ${width}w`).join(', '),
      );
      expect(image.getAttribute('sizes')).toBeTruthy();
      expect(image.getAttribute('width')).toBe(String(SCREEN_SIZE.width));
      expect(image.getAttribute('height')).toBe(String(SCREEN_SIZE.height));
      // None of them is the first thing read, so none is fetched before it is reached.
      expect(image.getAttribute('loading')).toBe('lazy');
      expect(image.getAttribute('decoding')).toBe('async');
    }
  });
});

describe('the screenshots the page asks for', () => {
  const folder = path.resolve(import.meta.dirname, '../../../../public/screenshots');
  /** What a picture may weigh, by its width: the page shows four of them. */
  const budget: Record<(typeof SCREEN_WIDTHS)[number], number> = { 1104: 110_000, 2208: 260_000 };

  it('reserves a whole number of pixels, in the proportions of the window they are taken in', () => {
    expect(Number.isInteger(SCREEN_SIZE.height)).toBe(true);
    expect(SCREEN_SIZE.width / SCREEN_SIZE.height).toBeCloseTo(
      SCREEN_VIEWPORT.width / SCREEN_VIEWPORT.height,
      2,
    );
  });

  it('are all in the repository, each within its weight', () => {
    for (const name of SCREEN_NAMES) {
      for (const lang of ['he', 'en'] as const) {
        for (const theme of SCREEN_THEMES) {
          for (const width of SCREEN_WIDTHS) {
            const file = path.join(folder, screenFileName(name, lang, theme, width));
            expect(existsSync(file), file).toBe(true);
            expect(statSync(file).size, file).toBeLessThanOrEqual(budget[width]);
          }
        }
      }
    }
  });
});

describe('what a search result shows', () => {
  it.each(['he', 'en'] as const)('fits the %s description in a result without cutting it', lang => {
    expect(LANDING_SEO[lang].description.length).toBeLessThanOrEqual(162);
    expect(LANDING_SEO[lang].title.startsWith('Accounter')).toBe(true);
  });
});
