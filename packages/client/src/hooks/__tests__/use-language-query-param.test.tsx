import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useLanguageQueryParam } from '../use-language-query-param.js';
import { useUrlQuery } from '../use-url-query.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Lang = 'de' | 'fr' | 'he';
const PARAM = 'viewLang';
const OTHER = 'filters';

let container: HTMLDivElement;
let root: Root;
let router: ReturnType<typeof createBrowserRouter> | undefined;
let setLang: (lang: Lang) => void;
let customSet: (lang: Lang) => void;
let setParam: (key: string, value?: string | null) => void;

function parse(value: string | null | undefined): Lang {
  return value === 'fr' || value === 'he' ? value : 'de';
}

function Harness(): ReactElement {
  const [lang, set] = useLanguageQueryParam<Lang>({
    param: PARAM,
    defaultValue: 'de',
    parse,
  });
  setLang = set;
  setParam = useUrlQuery().set;
  return <h1>{lang}</h1>;
}

async function mountAt(search: string): Promise<void> {
  window.history.replaceState(null, '', `/report${search}`);
  router = createBrowserRouter([{ path: '/report', element: <Harness /> }]);
  await act(async () => root.render(<RouterProvider router={router!} />));
}

const shown = (): string | null | undefined => container.querySelector('h1')?.textContent;
const urlParam = (key: string): string | null =>
  new URLSearchParams(window.location.search).get(key);

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  router?.dispose();
  router = undefined;
  container.remove();
});

describe('useLanguageQueryParam', () => {
  it('follows the configured param and falls back to the default value', async () => {
    await mountAt(`?${PARAM}=fr`);
    expect(shown()).toBe('fr');

    await act(async () => router!.navigate('/report'));
    expect(shown()).toBe('de');

    await act(async () => router!.navigate(`/report?${PARAM}=unknown`));
    expect(shown()).toBe('de');
  });

  it('writes non-default values and omits the configured default, replacing history', async () => {
    await mountAt('');
    const length = window.history.length;

    await act(async () => setLang('he'));
    expect(urlParam(PARAM)).toBe('he');
    expect(shown()).toBe('he');

    await act(async () => setLang('de'));
    expect(urlParam(PARAM)).toBeNull();
    expect(shown()).toBe('de');
    expect(window.history.length).toBe(length);
  });

  it('preserves other query params written directly or through useUrlQuery', async () => {
    await mountAt('');
    await act(async () => setLang('fr'));
    await act(async () => setParam(OTHER, 'f1'));
    expect(urlParam(PARAM)).toBe('fr');
    expect(urlParam(OTHER)).toBe('f1');

    await act(async () => setLang('de'));
    expect(urlParam(PARAM)).toBeNull();
    expect(urlParam(OTHER)).toBe('f1');
  });

  it('honours custom omitValues', async () => {
    window.history.replaceState(null, '', '/report?viewLang=he');
    router = createBrowserRouter([
      {
        path: '/report',
        element: (
          <CustomOmit />
        ),
      },
    ]);
    await act(async () => root.render(<RouterProvider router={router!} />));

    await act(async () => customSet('fr'));
    expect(urlParam(PARAM)).toBe('fr');
    await act(async () => customSet('he'));
    expect(urlParam(PARAM)).toBeNull();
  });
});

function CustomOmit(): ReactElement {
  const [lang, set] = useLanguageQueryParam<Lang>({
    param: PARAM,
    defaultValue: 'de',
    parse,
    omitValues: ['he'],
  });
  customSet = set;
  return <h1>{lang}</h1>;
}
