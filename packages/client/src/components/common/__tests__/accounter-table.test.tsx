import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AccounterTable } from '../accounter-table.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('AccounterTable with details', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    act(() =>
      root.render(
        <AccounterTable
          items={['one', 'two']}
          columns={[{ title: 'Name', value: item => item }]}
          moreInfo={item => <p>details of {item}</p>}
          showButton
        />,
      ),
    );
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const expandButtons = () => [
    ...container.querySelectorAll<HTMLButtonElement>('button[aria-expanded]'),
  ];
  const click = (element: Element) =>
    act(() => {
      element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    });

  it('has the expand button in the first cell of the row', () => {
    const firstCell = container.querySelector('tbody tr')!.firstElementChild!;

    expect(firstCell.querySelector('button')?.getAttribute('aria-label')).toBe('Expand info');
    expect(container.querySelector('thead th')?.textContent).toBe('More Info');
  });

  it('opens and closes the details with the button', () => {
    click(expandButtons()[0]);
    expect(container.textContent).toContain('details of one');
    expect(container.textContent).not.toContain('details of two');
    expect(expandButtons()[0].getAttribute('aria-expanded')).toBe('true');

    click(expandButtons()[0]);
    expect(container.textContent).not.toContain('details of one');
  });

  it('opens the details with a click on the row, and leaves clicks in the details alone', () => {
    click(container.querySelectorAll('tbody td')[1]);
    expect(container.textContent).toContain('details of one');

    click([...container.querySelectorAll('p')].find(p => p.textContent === 'details of one')!);
    expect(container.textContent).toContain('details of one');
  });

  it('closes one row after all were opened', () => {
    click([...container.querySelectorAll('button')].find(b => b.textContent === 'Show All')!);
    expect(container.textContent).toContain('details of two');

    click(expandButtons()[0]);
    expect(container.textContent).not.toContain('details of one');
    expect(container.textContent).toContain('details of two');
  });
});
