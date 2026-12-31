import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createBrowserRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useUrlQuery } from '../../../../../hooks/use-url-query.js';
import { DEPRECIATION_REPORT_FILTERS_QUERY_PARAM } from '../depreciation-report-filters-utils.js';
import { t, type ReportLang } from '../i18n.js';
import { useReportLang } from '../use-report-lang.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const FILTERS = DEPRECIATION_REPORT_FILTERS_QUERY_PARAM;

let container: HTMLDivElement;
let root: Root;
let router: ReturnType<typeof createBrowserRouter> | undefined;
let setLang: (lang: ReportLang) => void;
let setParam: (key: string, value?: string | null) => void;

/** The report's language hook next to `useUrlQuery`, which the filters component writes with */
function Harness(): ReactElement {
  const [lang, set] = useReportLang();
  setLang = set;
  setParam = useUrlQuery().set;
  return <h1>{t(lang, 'pageTitle')}</h1>;
}

async function mountAt(search: string): Promise<void> {
  window.history.replaceState(null, '', `/reports/depreciation${search}`);
  router = createBrowserRouter([{ path: '/reports/depreciation', element: <Harness /> }]);
  await act(async () => root.render(<RouterProvider router={router!} />));
}

const title = (): string | null | undefined => container.querySelector('h1')?.textContent;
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

describe('useReportLang', () => {
  it('follows the URL', async () => {
    await mountAt('?lang=he');
    expect(title()).toBe('דוח פחת');

    await act(async () => router!.navigate('/reports/depreciation'));
    expect(title()).toBe('Depreciation Report');
  });

  it('writes he to the URL and removes the param for en, without new history entries', async () => {
    await mountAt('');
    const length = window.history.length;

    await act(async () => setLang('he'));
    expect(urlParam('lang')).toBe('he');
    expect(title()).toBe('דוח פחת');

    await act(async () => setLang('en'));
    expect(urlParam('lang')).toBeNull();
    expect(title()).toBe('Depreciation Report');
    expect(window.history.length).toBe(length);
  });

  it('keeps the filters param written after the language', async () => {
    await mountAt('');
    await act(async () => setLang('he'));
    await act(async () => setParam(FILTERS, 'f1'));

    expect(urlParam('lang')).toBe('he');
    expect(urlParam(FILTERS)).toBe('f1');
  });

  it('keeps the filters param written before the language', async () => {
    await mountAt('');
    await act(async () => setParam(FILTERS, 'f1'));
    await act(async () => setLang('he'));
    expect(urlParam(FILTERS)).toBe('f1');
    expect(urlParam('lang')).toBe('he');

    await act(async () => setParam(FILTERS, 'f2'));
    await act(async () => setLang('en'));
    expect(urlParam(FILTERS)).toBe('f2');
    expect(urlParam('lang')).toBeNull();
  });
});
