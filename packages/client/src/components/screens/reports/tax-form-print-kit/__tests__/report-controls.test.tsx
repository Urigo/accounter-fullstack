import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ReportControls } from '../report-controls.js';
import { byTestId, cleanup, render } from './render-helper.js';

type SelectMockProps = {
  value?: string;
  onValueChange?: (value: string) => void;
  children?: React.ReactNode;
};

// A plain stand-in for the Radix select, which needs a real pointer to open: each Select shows its
// current value and its items, and a click on an item picks it.
vi.mock('../../../../ui/select.js', () => ({
  Select: ({ value, onValueChange, children }: SelectMockProps) =>
    React.createElement(
      'div',
      { 'data-testid': 'select', 'data-value': value },
      React.Children.map(children, child =>
        React.isValidElement(child)
          ? React.cloneElement(child as React.ReactElement<{ onPick?: unknown }>, {
              onPick: onValueChange,
            })
          : child,
      ),
    ),
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: ({
    children,
    onPick,
  }: {
    children?: React.ReactNode;
    onPick?: (value: string) => void;
  }) =>
    React.createElement(
      'ul',
      null,
      React.Children.map(children, child =>
        React.isValidElement(child)
          ? React.cloneElement(child as React.ReactElement<{ onPick?: unknown }>, { onPick })
          : child,
      ),
    ),
  SelectItem: ({
    value,
    children,
    onPick,
  }: {
    value: string;
    children?: React.ReactNode;
    onPick?: (value: string) => void;
  }) => React.createElement('li', { 'data-item': value, onClick: () => onPick?.(value) }, children),
}));

afterEach(cleanup);

const items = (el: Element) => [...el.querySelectorAll('li')].map(li => li.dataset.item);

describe('ReportControls', () => {
  it('lists the years it is given and reports the one picked', async () => {
    const onYearChange = vi.fn();
    const el = await render(
      <ReportControls year={2024} onYearChange={onYearChange} years={[2025, 2024, 2023]} />,
    );
    const selects = el.querySelectorAll('[data-testid="select"]');
    expect(selects).toHaveLength(1);
    expect(selects[0].getAttribute('data-value')).toBe('2024');
    expect(items(selects[0])).toEqual(['2025', '2024', '2023']);

    (el.querySelector('li[data-item="2023"]') as HTMLElement).click();
    expect(onYearChange).toHaveBeenCalledWith(2023);
  });

  it('is on screen only', async () => {
    const el = await render(<ReportControls year={2024} onYearChange={vi.fn()} years={[2024]} />);
    expect(byTestId(el, 'report-controls').className).toContain('print:hidden');
  });

  it('has no company picker unless there is a choice and a handler', async () => {
    const owners = [
      { id: 'a', name: 'Alpha' },
      { id: 'b', name: 'Beta' },
    ];
    const withoutHandler = await render(
      <ReportControls year={2024} onYearChange={vi.fn()} years={[2024]} owners={owners} />,
    );
    expect(withoutHandler.querySelectorAll('[data-testid="select"]')).toHaveLength(1);
    cleanup();

    const single = await render(
      <ReportControls
        year={2024}
        onYearChange={vi.fn()}
        years={[2024]}
        owners={[owners[0]]}
        ownerId="a"
        onOwnerChange={vi.fn()}
      />,
    );
    expect(single.querySelectorAll('[data-testid="select"]')).toHaveLength(1);
  });

  it('picks the company when there is more than one', async () => {
    const onOwnerChange = vi.fn();
    const el = await render(
      <ReportControls
        year={2024}
        onYearChange={vi.fn()}
        years={[2024]}
        owners={[
          { id: 'a', name: 'Alpha' },
          { id: 'b', name: 'Beta' },
        ]}
        ownerId="a"
        onOwnerChange={onOwnerChange}
      />,
    );
    const [, ownerSelect] = el.querySelectorAll('[data-testid="select"]');
    expect(ownerSelect.getAttribute('data-value')).toBe('a');
    expect(items(ownerSelect)).toEqual(['a', 'b']);
    expect(ownerSelect.textContent).toBe('AlphaBeta');

    (ownerSelect.querySelector('li[data-item="b"]') as HTMLElement).click();
    expect(onOwnerChange).toHaveBeenCalledWith('b');
  });

  it('shows further controls after the year', async () => {
    const el = await render(
      <ReportControls year={2024} onYearChange={vi.fn()} years={[2024]}>
        <span data-testid="extra">extra</span>
      </ReportControls>,
    );
    expect(byTestId(el, 'report-controls').lastElementChild).toBe(byTestId(el, 'extra'));
  });
});
