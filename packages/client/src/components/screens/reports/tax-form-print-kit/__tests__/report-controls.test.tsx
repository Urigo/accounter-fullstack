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

  it('shows further controls after the year', async () => {
    const el = await render(
      <ReportControls year={2024} onYearChange={vi.fn()} years={[2024]}>
        <span data-testid="extra">extra</span>
      </ReportControls>,
    );
    expect(byTestId(el, 'report-controls').lastElementChild).toBe(byTestId(el, 'extra'));
  });
});
