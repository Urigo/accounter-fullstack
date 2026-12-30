import { act, type ReactElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { formatLongDate } from '../../../../../../helpers/dates.js';
import { parseLastExport, Step10ExportTrialBalance } from '../index.js';

vi.mock('../../step-with-link.js', () => ({
  StepWithLink: ({ footer }: { footer?: ReactNode }): ReactElement => <div>{footer}</div>,
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const EXPORTED_AT = '2032-02-03T10:00:00.000000+00:00';

describe('Step10ExportTrialBalance', () => {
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

  const render = (evidence: string | null, refetchSavedSteps?: () => Promise<void>): void =>
    act(() =>
      root.render(
        <Step10ExportTrialBalance
          id="10"
          title="Export"
          year={2031}
          adminBusinessId="owner-1"
          savedSteps={
            [{ id: 'row', stepId: '10', status: 'PENDING', notes: null, evidence }] as never
          }
          refetchSavedSteps={refetchSavedSteps}
        />,
      ),
    );

  it('shows the date of the last export', () => {
    render(JSON.stringify({ lastExportedAt: EXPORTED_AT }));
    expect(container.textContent).toBe(
      `Last exported on ${formatLongDate(new Date(EXPORTED_AT))}`,
    );
  });

  it('says when no export was recorded', () => {
    render(null);
    expect(container.textContent).toBe('No export recorded yet');
  });

  it('asks for the date again when its browser tab is shown again', () => {
    const refetch = vi.fn(async () => {});
    render(null, refetch);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it('reads no date from evidence it does not know', () => {
    expect(parseLastExport('{')).toBeNull();
    expect(parseLastExport('null')).toBeNull();
    expect(parseLastExport('{"lastExportedAt":"soon"}')).toBeNull();
    expect(parseLastExport('{"lastExportedAt":7}')).toBeNull();
  });
});
