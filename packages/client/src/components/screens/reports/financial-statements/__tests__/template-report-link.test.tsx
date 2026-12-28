import { afterEach, describe, expect, it } from 'vitest';
import { byTestId, cleanup, render } from '../../tax-form-print-kit/__tests__/render-helper.js';
import { TemplateReportLink, templateReportHref } from '../template-report-link.js';

const OWNER = '00000000-0000-0000-0000-0000000000a1';

/** The parts of a dynamic report link, read back from its query string. */
const partsOf = (href: string) => {
  const url = new URL(href, 'https://example.test');
  return { path: url.pathname, ...Object.fromEntries(url.searchParams) };
};

describe('templateReportHref', () => {
  it('opens the balance sheet template from the beginning of the books to the end of the year', () => {
    expect(partsOf(templateReportHref('balanceSheet', OWNER, 2024, 'Balance sheet 2024'))).toEqual({
      path: '/reports/dynamic-report',
      from: '1900-01-01',
      to: '2024-12-31',
      owner: OWNER,
      template: 'Balance sheet 2024',
    });
  });

  it('opens the profit and loss template for the year', () => {
    expect(
      partsOf(templateReportHref('profitAndLoss', OWNER, 2024, 'רווח והפסד 2024 & more')),
    ).toEqual({
      path: '/reports/dynamic-report',
      from: '2024-01-01',
      to: '2024-12-31',
      owner: OWNER,
      // a name with spaces, Hebrew and a separator of the query string comes back whole
      template: 'רווח והפסד 2024 & more',
    });
  });

  it('leaves the owner out when none is known: the report opens on the active business', () => {
    expect(partsOf(templateReportHref('balanceSheet', undefined, 2024, 'T'))).not.toHaveProperty(
      'owner',
    );
  });
});

describe('TemplateReportLink', () => {
  afterEach(cleanup);

  it.each([
    ['balanceSheet', 'Balance sheet 2024', '1900-01-01'],
    ['profitAndLoss', 'Profit and loss 2024', '2024-01-01'],
  ] as const)('names the template of the %s tab and opens it in a new tab', async (statement, name, from) => {
    const el = await render(
      <TemplateReportLink statement={statement} ownerId={OWNER} year={2024} templateName={name} />,
    );
    const link = byTestId(el, `template-report-${statement}`).querySelector('a')!;
    expect(link.textContent).toBe(name);
    expect(link.target).toBe('_blank');
    expect(link.rel).toBe('noopener noreferrer');
    expect(partsOf(link.getAttribute('href')!)).toMatchObject({
      template: name,
      from,
      to: '2024-12-31',
      owner: OWNER,
    });
  });

  it.each([
    ['balanceSheet', 'No dynamic report template is chosen for the balance sheet, so there is no report to open.'],
    [
      'profitAndLoss',
      'No dynamic report template is chosen for the profit and loss statement, so there is no report to open.',
    ],
  ] as const)('says so, with no link, when the %s has no template', async (statement, sentence) => {
    const el = await render(
      <TemplateReportLink statement={statement} ownerId={OWNER} year={2024} templateName={null} />,
    );
    const line = byTestId(el, `template-report-${statement}`);
    expect(line.querySelector('a')).toBeNull();
    expect(line.textContent).toBe(sentence);
  });
});
