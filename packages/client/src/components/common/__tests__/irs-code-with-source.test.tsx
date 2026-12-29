import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { formatIrsCode } from '../../../helpers/irs-codes.js';
import { IrsCodeWithSource } from '../irs-code-with-source.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('IrsCodeWithSource', () => {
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

  const render = (
    irsCode: number | null,
    defaultIrsCode: number | null,
    emptyLabel?: string,
  ): void =>
    act(() =>
      root.render(
        <IrsCodeWithSource
          irsCode={irsCode}
          defaultIrsCode={defaultIrsCode}
          emptyLabel={emptyLabel}
        />,
      ),
    );

  it("shows the sort code's default, muted, for a business without an IRS code", () => {
    render(null, 2400);

    expect(container.textContent).toBe(formatIrsCode(2400));
    expect(container.querySelector('[data-irs-code-source="derived"]')).not.toBeNull();
  });

  it("marks an IRS code equal to the sort code's default as not in use", () => {
    render(2400, 2400);

    expect(container.textContent).toBe(`${formatIrsCode(2400)}Not in use`);
  });

  it('shows an overriding IRS code as is', () => {
    render(2300, 2400);

    expect(container.textContent).toBe(formatIrsCode(2300));
    expect(container.textContent).not.toContain('Not in use');
  });

  it('shows an em dash when there is neither, or the label given for that', () => {
    render(null, null);
    expect(container.textContent).toBe('—');

    render(null, null, 'N/A');
    expect(container.textContent).toBe('N/A');
  });
});
