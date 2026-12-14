import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { formatIrsCode } from '../../../helpers/irs-codes.js';
import { IrsCodeCell } from '../columns.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('IrsCodeCell', () => {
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

  const render = (irsCode: number | null, sortCodeDefaultIrsCode: number | null): void =>
    act(() => root.render(<IrsCodeCell row={{ irsCode, sortCodeDefaultIrsCode }} />));

  it("shows the sort code's default, muted, for a business without an IRS code", () => {
    render(null, 2400);

    expect(container.textContent).toBe(formatIrsCode(2400));
    expect(container.querySelector('[title="Sort code default"]')).not.toBeNull();
  });

  it("marks an IRS code equal to the sort code's default as redundant", () => {
    render(2400, 2400);

    expect(container.textContent).toBe(`${formatIrsCode(2400)}Redundant`);
  });

  it('shows an overriding IRS code as is', () => {
    render(2300, 2400);

    expect(container.textContent).toBe(formatIrsCode(2300));
    expect(container.textContent).not.toContain('Redundant');
  });

  it('shows an em dash when there is neither', () => {
    render(null, null);

    expect(container.textContent).toBe('—');
  });
});
