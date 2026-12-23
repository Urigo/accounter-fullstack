import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PayrollRunFileKind } from '../../../gql/graphql.js';
import type { GeneratedRunFiles } from '../../../hooks/use-payroll-run-mutations.js';
import { EmployerSettingsForm, validateEmployerSettings } from '../employer-settings.js';
import { defaultPaymentDate, GenerateFilesDialog } from '../payroll-run/generate-files-dialog.js';

const { generateMock, saveMock } = vi.hoisted(() => ({
  generateMock: vi.fn<(variables: { month: string; paymentDate?: string | null }) => Promise<unknown>>(),
  saveMock: vi.fn<(variables: { input: Record<string, unknown> }) => Promise<boolean>>(),
}));

vi.mock('urql', () => ({ useQuery: vi.fn(), useClient: () => ({ query: vi.fn() }) }));

vi.mock('../../../hooks/use-payroll-run-mutations.js', () => ({
  useGeneratePayrollRunFiles: () => ({ fetching: false, execute: generateMock }),
}));

vi.mock('../../../hooks/use-payroll-employer-settings.js', () => ({
  useUpdatePayrollEmployerSettings: () => ({ fetching: false, execute: saveMock }),
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

/** Synthetic registrations: no real employer. */
const SETTINGS = {
  __typename: 'PayrollEmployerSettings' as const,
  id: 'settings-1',
  deductionFileNumber: '912345678',
  nationalInsuranceFileNumber: null,
  masavInstitutionCode: '12345678',
  masavSenderCode: '12345',
  contactFirstName: 'Dana',
  contactLastName: 'Example',
  contactPhone: null,
  contactMobile: null,
  contactEmail: 'payroll@example.com',
  bankNumber: 12,
  branchNumber: 345,
  accountNumber: '123456',
};

describe('payroll run files and settings', () => {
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
    generateMock.mockReset();
    saveMock.mockReset();
  });

  const button = (label: string): HTMLButtonElement | undefined =>
    [...document.querySelectorAll('button')].find(
      candidate => candidate.textContent?.trim() === label,
    );

  it('pays salaries on the 9th of the next month by default', () => {
    expect(defaultPaymentDate('2026-11')).toBe('2026-12-09');
    expect(defaultPaymentDate('2026-12')).toBe('2027-01-09');
  });

  it('generates the files and lists the skipped ones with their reason', async () => {
    const result: GeneratedRunFiles = {
      files: [
        {
          id: 'f1',
          kind: PayrollRunFileKind.BituachLeumiReport,
          fileName: 'bl-2026-11.csv',
          mimeType: 'text/csv',
          fundId: null,
          createdAt: new Date('2026-12-01T10:00:00.000Z'),
        },
      ],
      skipped: [
        {
          kind: PayrollRunFileKind.Masav,
          fundId: null,
          reason: 'The MASAV institution code is not set',
        },
      ],
    };
    generateMock.mockResolvedValue(result);
    const onGenerated = vi.fn();

    await act(async () => {
      root.render(
        <GenerateFilesDialog open onOpenChange={vi.fn()} month="2026-11" onGenerated={onGenerated} />,
      );
    });
    await act(async () => button('Generate files')?.click());

    expect(generateMock).toHaveBeenCalledWith({ month: '2026-11', paymentDate: '2026-12-09' });
    expect(onGenerated).toHaveBeenCalled();
    const skipped = document.querySelector('[data-testid="skipped-files"]');
    expect(skipped?.textContent).toContain('MASAV salary transfer');
    expect(skipped?.textContent).toContain('The MASAV institution code is not set');
    expect(document.querySelector('[data-testid="generated-files"]')?.textContent).toContain(
      'bl-2026-11.csv',
    );
  });

  it('shows the accountant the settings without a way to change them', async () => {
    await act(async () => {
      root.render(
        <EmployerSettingsForm settings={SETTINGS} canEdit={false} onCancel={vi.fn()} onSaved={vi.fn()} />,
      );
    });
    const inputs = [...container.querySelectorAll('input')];
    expect(inputs.length).toBeGreaterThan(0);
    expect(inputs.every(input => input.disabled)).toBe(true);
    expect(container.querySelector<HTMLInputElement>('#employer-deductionFileNumber')?.value).toBe(
      '912345678',
    );
    expect(button('Save settings')).toBeUndefined();
  });

  it('saves the owner’s settings, clearing the empty fields', async () => {
    saveMock.mockResolvedValue(true);
    const onSaved = vi.fn();
    await act(async () => {
      root.render(
        <EmployerSettingsForm settings={SETTINGS} canEdit onCancel={vi.fn()} onSaved={onSaved} />,
      );
    });
    await act(async () => button('Save settings')?.click());
    expect(saveMock).toHaveBeenCalledWith({
      input: expect.objectContaining({
        deductionFileNumber: '912345678',
        nationalInsuranceFileNumber: null,
        bankNumber: 12,
        branchNumber: 345,
        accountNumber: '123456',
      }),
    });
    expect(onSaved).toHaveBeenCalled();
  });

  it('rejects registrations in the wrong format before sending them', () => {
    const form = {
      deductionFileNumber: '812345678',
      nationalInsuranceFileNumber: '',
      masavInstitutionCode: '1234',
      masavSenderCode: '12345',
      contactFirstName: '',
      contactLastName: '',
      contactPhone: '',
      contactMobile: '',
      contactEmail: '',
      bankNumber: '12',
      branchNumber: '345',
      accountNumber: '12-34',
    };
    expect(Object.keys(validateEmployerSettings(form)).sort()).toEqual([
      'accountNumber',
      'deductionFileNumber',
      'masavInstitutionCode',
    ]);
  });
});
