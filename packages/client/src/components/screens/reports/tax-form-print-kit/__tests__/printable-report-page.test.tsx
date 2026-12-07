import React, { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';

vi.mock('react-router-dom', () => ({
  useNavigate: () => vi.fn(),
  Link: ({ children }: { children: React.ReactNode }) => React.createElement('a', null, children),
}));

import {
  NotRequiredBanner,
  PrintableReportPage,
  printConfirmation,
  printWithErrorsMessage,
  ReloadingFade,
} from '../printable-report-page.js';
import { byTestId, cleanup, render } from './render-helper.js';

const printButton = (el: HTMLElement) =>
  [...el.querySelectorAll('button')].find(button => button.textContent?.includes('Print'))!;

type PageProps = Partial<Parameters<typeof PrintableReportPage>[0]>;

const page = (props: PageProps = {}) => (
  <PrintableReportPage
    title="Form X"
    description="A form"
    printFileName="form-x-2024"
    ready
    fetching={false}
    controls={<div data-testid="controls">controls</div>}
    {...props}
  >
    <div data-testid="report">report</div>
  </PrintableReportPage>
);

describe('PrintableReportPage', () => {
  let printSpy: MockInstance<typeof window.print>;
  let confirmSpy: MockInstance<typeof window.confirm>;
  beforeEach(() => {
    // happy-dom has no print() or confirm() to spy on
    window.print ??= () => undefined;
    window.confirm ??= () => true;
    printSpy = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
    document.title = 'Accounter';
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('shows the controls and the report, and prints straight away when there are no errors', async () => {
    const el = await render(page());
    expect(byTestId(el, 'controls')).not.toBeNull();
    expect(byTestId(el, 'report')).not.toBeNull();
    await act(async () => printButton(el).click());
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(printSpy).toHaveBeenCalledTimes(1);
  });

  it('shows the report only once it is ready, and cannot print before', async () => {
    const el = await render(page({ ready: false }));
    expect(el.querySelector('[data-testid="report"]')).toBeNull();
    expect(printButton(el).disabled).toBe(true);
    // the controls stay, so the year can still be changed
    expect(byTestId(el, 'controls')).not.toBeNull();
  });

  it('cannot print while it reloads, and still shows the previous report', async () => {
    const el = await render(page({ fetching: true }));
    expect(printButton(el).disabled).toBe(true);
    expect(byTestId(el, 'report')).not.toBeNull();
    // the spinner is only for the first load
    expect(el.querySelector('svg.print\\:hidden')).toBeNull();
  });

  it('shows a spinner, hidden in print, during the first load', async () => {
    const el = await render(page({ ready: false, fetching: true }));
    expect(el.querySelector('svg.print\\:hidden')).not.toBeNull();
  });

  it('shows the load error inline, preferring the GraphQL message, then the network one', async () => {
    const graphql = await render(
      page({
        ready: false,
        error: {
          message: '[GraphQL] wrapped',
          graphQLErrors: [{ message: 'Not allowed' }],
          networkError: { message: 'offline' },
        },
      }),
    );
    expect(graphql.textContent).toContain('Could not load the report');
    expect(graphql.textContent).toContain('Not allowed');
    expect(graphql.textContent).not.toContain('wrapped');
    cleanup();

    const network = await render(
      page({
        ready: false,
        error: { message: 'wrapped', graphQLErrors: [], networkError: { message: 'offline' } },
      }),
    );
    expect(network.textContent).toContain('offline');
    cleanup();

    const plain = await render(page({ ready: false, error: { message: 'plain failure' } }));
    expect(plain.textContent).toContain('plain failure');
    expect(plain.querySelector('[role="alert"]')?.className).toContain('print:hidden');
  });

  it('asks before printing with errors, and prints only when confirmed', async () => {
    confirmSpy.mockReturnValueOnce(false).mockReturnValueOnce(true);
    const el = await render(page({ errorCount: 2 }));

    await act(async () => printButton(el).click());
    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(confirmSpy.mock.calls[0][0]).toContain('2 unresolved errors');
    expect(printSpy).not.toHaveBeenCalled();

    await act(async () => printButton(el).click());
    expect(printSpy).toHaveBeenCalledTimes(1);
  });

  it('asks before printing when there is a notice, even without errors', async () => {
    confirmSpy.mockReturnValueOnce(false);
    const el = await render(page({ printNotice: 'Parts B to D are left to fill in by hand.' }));

    await act(async () => printButton(el).click());
    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(confirmSpy.mock.calls[0][0]).toContain('Parts B to D are left to fill in by hand.');
    expect(confirmSpy.mock.calls[0][0]).toContain('Print it anyway?');
    expect(printSpy).not.toHaveBeenCalled();
  });

  it('puts the notice and the errors in one question', () => {
    expect(printConfirmation(0)).toBeNull();
    expect(printConfirmation(2)).toBe(printWithErrorsMessage(2));
    expect(printConfirmation(0, 'Note.')).toBe('Note.\n\nPrint it anyway?');
    expect(printConfirmation(1, 'Note.')).toBe(`Note.\n\n${printWithErrorsMessage(1)}`);
  });

  it('disables printing when told there is nothing to print', async () => {
    const el = await render(page({ printDisabled: true }));
    expect(printButton(el).disabled).toBe(true);
    expect(byTestId(el, 'report')).not.toBeNull();
  });

  it('hides the print button in print', async () => {
    const el = await render(page());
    expect(printButton(el).className).toContain('print:hidden');
  });

  it('names the printed page after the file name, and puts the tab title back', async () => {
    await render(page());
    act(() => window.dispatchEvent(new Event('beforeprint')));
    expect(document.title).toBe('form-x-2024');
    act(() => window.dispatchEvent(new Event('afterprint')));
    expect(document.title).toBe('Accounter');
  });

  it('words the confirmation for one error and for several', () => {
    expect(printWithErrorsMessage(1)).toBe(
      'The report has 1 unresolved error: the form is not ready to file. Print it anyway?',
    );
    expect(printWithErrorsMessage(3)).toContain('3 unresolved errors');
  });
});

describe('NotRequiredBanner and ReloadingFade', () => {
  afterEach(cleanup);

  it('shows the banner on screen only', async () => {
    const el = await render(<NotRequiredBanner title="Not required">why</NotRequiredBanner>);
    const banner = byTestId(el, 'not-required-banner');
    expect(banner.className).toContain('print:hidden');
    expect(banner.textContent).toBe('Not requiredwhy');
  });

  it('dims its content only while fetching', async () => {
    const reloading = await render(<ReloadingFade fetching>x</ReloadingFade>);
    expect(reloading.firstElementChild?.className).toContain('opacity-60');
    cleanup();
    const idle = await render(<ReloadingFade fetching={false}>x</ReloadingFade>);
    expect(idle.firstElementChild?.className).not.toContain('opacity-60');
  });
});
