import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Step00CompanySetupQuery } from '../../../../../../relay/__generated__/Step00CompanySetupQuery.graphql.js';
import type { StepStatus } from '../../step-base.js';
import { groupSetupChecks, Step00CompanySetup } from '../index.js';
import { setupTargetHref } from '../setup-links.js';

const { useQueryMock, refetchMock } = vi.hoisted(() => ({
  useQueryMock: vi.fn(),
  refetchMock: vi.fn(),
}));

vi.mock('../../../../../../relay/section-query.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  useSectionQuery: (await import('../../../../../../relay/testing.js')).mockedSectionQuery(useQueryMock),
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

type Check = Step00CompanySetupQuery['response']['annualAuditSetupChecks']['items'][number];

const OWNER = '00000000-0000-0000-0000-0000000000aa';
const YEAR = 2025;

function check(overrides: Partial<Check> & Pick<Check, 'checkId'>): Check {
  return {
    id: `${OWNER}:${YEAR}:${overrides.checkId}`,
    area: 'IDENTITY',
    severity: 'WARNING',
    message: `Message of ${overrides.checkId}`,
    target: 'BUSINESS_ADMIN',
    details: [],
    ...overrides,
  };
}

let root: Root | undefined;
let container: HTMLDivElement | undefined;

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = undefined;
  container = undefined;
  vi.clearAllMocks();
});

function render(
  result: { status: 'COMPLETED' | 'PENDING'; items: Check[] } | undefined,
  {
    fetching = false,
    error,
    onForm901aNote,
  }: {
    fetching?: boolean;
    error?: Error;
    onForm901aNote?: (note: string | null) => void;
  } = {},
) {
  useQueryMock.mockReturnValue([
    {
      data: result
        ? { annualAuditSetupChecks: { id: `${OWNER}:${YEAR}`, ...result } }
        : undefined,
      fetching,
      error,
    },
    refetchMock,
  ]);
  const statuses: StepStatus[] = [];
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  act(() =>
    root!.render(
      <Step00CompanySetup
        id="0"
        title="Company and Year Setup"
        year={YEAR}
        adminBusinessId={OWNER}
        savedSteps={undefined}
        onStatusChange={(_, status) => statuses.push(status)}
        onForm901aNote={onForm901aNote}
      />,
    ),
  );
  return { statuses };
}

describe('Step00CompanySetup', () => {
  it('asks for the audited year of the active business', () => {
    render({ status: 'COMPLETED', items: [] });
    expect(useQueryMock).toHaveBeenCalledWith(
      expect.objectContaining({
        query: 'Step00CompanySetupQuery',
        variables: { ownerId: OWNER, year: YEAR },
        pause: false,
      }),
    );
  });

  it('is completed when the server finds no error, and says so', () => {
    const { statuses } = render({
      status: 'COMPLETED',
      items: [check({ checkId: 'form901a.notRequired', area: 'FORM_901A', severity: 'INFO' })],
    });
    expect(statuses.at(-1)).toBe('completed');
    expect(container!.textContent).toContain('Every company and year fact');
  });

  it('hands over the note that form 901א is not required instead of showing it', () => {
    const onForm901aNote = vi.fn<(note: string | null) => void>();
    render(
      {
        status: 'COMPLETED',
        items: [check({ checkId: 'form901a.notRequired', area: 'FORM_901A', severity: 'INFO' })],
      },
      { onForm901aNote },
    );
    expect(onForm901aNote).toHaveBeenLastCalledWith('Message of form901a.notRequired');
    expect(container!.textContent).not.toContain('form901a.notRequired');
    expect(container!.querySelector('section')).toBeNull();
  });

  it('keeps the note that form 901א is required, and hands over nothing', () => {
    const onForm901aNote = vi.fn<(note: string | null) => void>();
    render(
      {
        status: 'COMPLETED',
        items: [check({ checkId: 'form901a.required', area: 'FORM_901A', severity: 'INFO' })],
      },
      { onForm901aNote },
    );
    expect(onForm901aNote).toHaveBeenLastCalledWith(null);
    expect(container!.textContent).toContain('Message of form901a.required');
  });

  it('is pending with errors, groups the checks by area, errors first, with edit links', () => {
    const { statuses } = render({
      status: 'PENDING',
      items: [
        check({
          checkId: 'shareholders.dividendRights.total',
          area: 'SHAREHOLDERS',
          severity: 'ERROR',
          target: 'REPORT_1214_SHAREHOLDERS',
        }),
        check({ checkId: 'representative.name.missing', area: 'REPRESENTATIVE' }),
        check({
          checkId: 'regimes.taxRate.missing',
          area: 'REGIMES',
          severity: 'ERROR',
          target: 'NONE',
        }),
        check({
          checkId: 'profile1214.declarations.issues',
          area: 'PROFILE_1214',
          target: 'REPORT_1214_DECLARATIONS',
          details: ['Answer question one', 'Answer question two'],
        }),
      ],
    });
    expect(statuses.at(-1)).toBe('pending');

    const headings = [...container!.querySelectorAll('section h4')].map(h => h.textContent);
    expect(headings).toEqual([
      'Tax rate and incentive regimes',
      'Shareholders',
      'Tax representative',
      'Form 1214 profile',
    ]);

    const row = (checkId: string) =>
      container!.querySelector<HTMLElement>(`[data-check-id="${checkId}"]`)!;
    expect(row('shareholders.dividendRights.total').querySelector('a')?.getAttribute('href')).toBe(
      '/reports/1214?year=2025#shareholders',
    );
    expect(row('representative.name.missing').querySelector('a')?.getAttribute('href')).toBe(
      `/businesses/${OWNER}?tab=admin`,
    );
    expect(row('representative.name.missing').querySelector('a')?.getAttribute('target')).toBe(
      '_blank',
    );
    // no screen edits the tax rate: no link
    expect(row('regimes.taxRate.missing').querySelector('a')).toBeNull();
    expect(row('profile1214.declarations.issues').textContent).toContain('Answer question two');

    expect(container!.textContent).toContain('2 errors');
    expect(container!.textContent).toContain('2 warnings');
  });

  it('reports loading while the checks run', () => {
    const { statuses } = render(undefined, { fetching: true });
    expect(statuses.at(-1)).toBe('loading');
  });

  it('shows why the checks could not run, once, in the step', () => {
    render(undefined, { error: new Error('The setup could not be read') });
    expect(container!.textContent).toContain('The setup could not be read');
    expect(useQueryMock).toHaveBeenCalledWith(expect.objectContaining({ quiet: true }));
  });

  it('rechecks', () => {
    render({ status: 'COMPLETED', items: [] });
    const recheck = [...container!.querySelectorAll('button')].find(
      button => button.textContent === 'Recheck',
    );
    act(() => recheck!.click());
    expect(refetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('groupSetupChecks', () => {
  it('orders areas by their worst severity, then in form order, and leaves out empty ones', () => {
    const groups = groupSetupChecks([
      check({ checkId: 'a', area: 'FORM_901A', severity: 'INFO' }),
      check({ checkId: 'b', area: 'IDENTITY', severity: 'INFO' }),
      check({ checkId: 'c', area: 'FORM_973', severity: 'WARNING' }),
      check({ checkId: 'd', area: 'IDENTITY', severity: 'ERROR' }),
    ]);
    expect(groups.map(group => group.area)).toEqual(['IDENTITY', 'FORM_973', 'FORM_901A']);
    expect(groups[0].items.map(item => item.checkId)).toEqual(['d', 'b']);
  });
});

describe('setupTargetHref', () => {
  it('links every target to its screen', () => {
    const at = (target: Check['target']) => setupTargetHref(target, { year: YEAR, ownerId: OWNER });
    expect(at('BUSINESS_CONTACT')).toBe(`/businesses/${OWNER}?tab=contact`);
    expect(at('TAX_INCENTIVES')).toBe(`/businesses/${OWNER}?tab=admin`);
    expect(at('REPORT_1214_COMPANY')).toBe('/reports/1214?year=2025#company');
    expect(at('REPORT_1214_PREPARER')).toBe('/reports/1214?year=2025#preparer');
    expect(at('REPORT_1214_OTHER_DETAILS')).toBe('/reports/1214?year=2025#amounts');
    expect(at('REPORT_1214_RELATED_COMPANIES')).toBe('/reports/1214?year=2025#related-companies');
    expect(at('REPORT_1214_RD_INVESTMENTS')).toBe('/reports/1214?year=2025#rd-investments');
    expect(at('REPORT_1214')).toBe('/reports/1214?year=2025');
    expect(at('REPORT_973')).toBe('/reports/973?year=2025');
    expect(at('REPORT_901A')).toBe('/reports/901a?year=2025');
    expect(at('WORKERS')).toBe('/workers');
    expect(at('NONE')).toBeNull();
  });
});
