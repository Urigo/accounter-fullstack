import { act, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { expect, it, vi } from 'vitest';
import { t, type ReportLang } from '../i18n.js';
import { useReportLang } from '../use-report-lang.js';

vi.mock('../../../../../i18n/index.js', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../../../i18n/index.js')>()),
  language: 'he',
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let setLang: (lang: ReportLang) => void;

function Harness(): ReactElement {
  const [lang, set] = useReportLang();
  setLang = set;
  return <h1>{t(lang, 'pageTitle')}</h1>;
}

it('opens in Hebrew when the interface is in Hebrew, and can be switched to English and back', async () => {
  window.history.replaceState(null, '', '/reports/depreciation');
  const container = document.createElement('div');
  const root = createRoot(container);
  const router = createMemoryRouter([{ path: '*', element: <Harness /> }]);
  await act(async () => root.render(<RouterProvider router={router} />));
  expect(container.textContent).toBe('דוח פחת');

  await act(async () => setLang('en'));
  expect(router.state.location.search).toBe('?lang=en');
  expect(container.textContent).toBe('Depreciation Report');

  await act(async () => setLang('he'));
  expect(router.state.location.search).toBe('');
  expect(container.textContent).toBe('דוח פחת');

  act(() => root.unmount());
  router.dispose();
});
