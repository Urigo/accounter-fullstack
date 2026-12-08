import { act, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isRowToggleClick } from '../row-toggle-click.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Row({ onToggle }: { onToggle: () => void }): ReactElement {
  return (
    <table>
      <tbody>
        <tr
          onClick={event => {
            if (isRowToggleClick(event)) {
              onToggle();
            }
          }}
        >
          <td>
            <span data-testid="text">Office supplies</span>
          </td>
          <td>
            <button type="button" data-testid="button">
              <svg data-testid="icon" />
            </button>
          </td>
          <td>
            <a href="/charges/1" data-testid="link">
              Link
            </a>
          </td>
          <td>
            <div role="checkbox" aria-checked="false" data-testid="checkbox" />
          </td>
          <td>
            <span data-row-click-ignore data-testid="ignored">
              Ignored
            </span>
            {createPortal(<div data-testid="portal">Menu</div>, document.body)}
          </td>
        </tr>
      </tbody>
    </table>
  );
}

describe('isRowToggleClick', () => {
  let container: HTMLDivElement;
  let root: Root;
  const onToggle = vi.fn<() => void>();

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    act(() => root.render(<Row onToggle={onToggle} />));
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    onToggle.mockReset();
    window.getSelection()?.removeAllRanges();
  });

  const click = (testId: string, init: MouseEventInit = {}): void => {
    const element = document.querySelector(`[data-testid="${testId}"]`);
    if (!element) {
      throw new Error(`no ${testId}`);
    }
    act(() => {
      element.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0, ...init }));
    });
  };

  it('toggles on a click on plain content in the row', () => {
    click('text');
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it.each(['button', 'icon', 'link', 'checkbox', 'ignored'])(
    'leaves the row alone on a click on a control (%s)',
    testId => {
      click(testId);
      expect(onToggle).not.toHaveBeenCalled();
    },
  );

  it('ignores clicks from a portal opened by something in the row', () => {
    click('portal');
    expect(onToggle).not.toHaveBeenCalled();
  });

  it('ignores clicks with a modifier key', () => {
    click('text', { metaKey: true });
    click('text', { shiftKey: true });
    expect(onToggle).not.toHaveBeenCalled();
  });

  it('ignores the click that ends a text selection', () => {
    const text = document.querySelector('[data-testid="text"]');
    const range = document.createRange();
    range.selectNodeContents(text!);
    window.getSelection()?.addRange(range);
    click('text');
    expect(onToggle).not.toHaveBeenCalled();
  });
});
