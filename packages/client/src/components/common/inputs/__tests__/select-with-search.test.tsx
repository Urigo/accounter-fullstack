// @vitest-environment happy-dom
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SelectWithSearch } from '../select-with-search.js';

type Option = { value: string; label: string };

const ENTITIES: Option[] = [
  { value: '3f2a8c1e-0000-4000-8000-00000000abcd', label: 'Google Ltd' },
  { value: '9b1d4e7a-0000-4000-8000-000000000002', label: 'amazon web services' },
  { value: 'c0ffee00-0000-4000-8000-000000000003', label: 'Shufersal' },
  { value: 'deadbeef-0000-4000-8000-000000000004', label: 'Bezeq' },
];

function Harness({
  options = ENTITIES,
  onChange,
}: {
  options?: Option[];
  onChange?: (value: string | null) => void;
}): React.ReactElement {
  const [search, setSearch] = useState<string | null>(null);
  const [value, setValue] = useState<string | null>(null);
  return (
    <SelectWithSearch
      options={options}
      value={value}
      onChange={next => {
        setValue(next);
        onChange?.(next);
      }}
      search={search}
      onSearchChange={setSearch}
      empty="No results found."
    />
  );
}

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

function trigger(): HTMLButtonElement {
  const found = container.querySelector<HTMLButtonElement>('[role="combobox"]');
  if (!found) {
    throw new Error('no trigger button rendered');
  }
  return found;
}

function open(options?: Option[], onChange?: (value: string | null) => void): void {
  act(() => {
    root.render(<Harness options={options} onChange={onChange} />);
  });
  act(() => trigger().click());
}

function input(): HTMLInputElement {
  const found = document.querySelector<HTMLInputElement>('[cmdk-input]');
  if (!found) {
    throw new Error('no search input rendered');
  }
  return found;
}

function type(text: string): void {
  // Go through the native setter so React's controlled-input tracking sees the change.
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  act(() => {
    setter?.call(input(), text);
    input().dispatchEvent(new Event('input', { bubbles: true }));
  });
}

function visibleLabels(): string[] {
  return [...document.querySelectorAll('[cmdk-item]')].map(
    item => item.querySelector('span')?.textContent ?? '',
  );
}

describe('SelectWithSearch search', () => {
  it('matches regardless of letter case', () => {
    open();
    const results = ['goo', 'GOO', 'Goo', 'AMAZON', 'shuf', 'SHUF'].map(query => {
      type(query);
      return visibleLabels();
    });
    expect(results[0]).toEqual(['Google Ltd']);
    expect(results[1]).toEqual(results[0]);
    expect(results[2]).toEqual(results[0]);
    expect(results[3]).toEqual(['amazon web services']);
    expect(results[4]).toEqual(['Shufersal']);
    expect(results[5]).toEqual(results[4]);
  });

  it('does not match on the option id', () => {
    open();
    type('abcd');
    expect(visibleLabels()).toEqual([]);
    expect(document.body.textContent).toContain('No results found.');
  });

  it('scrolls the list back to the top when the search changes', () => {
    open();
    const list = document.querySelector<HTMLElement>('[data-slot="command-list"]');
    if (!list) {
      throw new Error('no command list rendered');
    }
    list.scrollTop = 120;
    type('e');
    expect(list.scrollTop).toBe(0);
  });

  it('puts prefix matches first and keeps tied results in data order', () => {
    const TIED: Option[] = [
      { value: 'd', label: 'Delta ltd' },
      { value: 'a', label: 'Alpha ltd' },
      { value: 'c', label: 'Charlie ltd' },
    ];
    open(TIED);

    const dataOrder = ['Delta ltd', 'Alpha ltd', 'Charlie ltd'];
    type('ltd');
    expect(visibleLabels()).toEqual(dataOrder);

    // Every label contains an "a", but only "Alpha ltd" starts with one.
    type('a');
    expect(visibleLabels()).toEqual(['Alpha ltd', 'Delta ltd', 'Charlie ltd']);

    type('ltd');
    expect(visibleLabels()).toEqual(dataOrder);

    type('a');
    type('');
    expect(visibleLabels()).toEqual(dataOrder);
  });

  it('selects the clicked option by its value', () => {
    const changes: Array<string | null> = [];
    open(ENTITIES, value => changes.push(value));
    type('bez');
    const item = document.querySelector<HTMLElement>('[cmdk-item]');
    act(() => item?.click());
    expect(changes).toEqual(['deadbeef-0000-4000-8000-000000000004']);
    expect(trigger().textContent).toContain('Bezeq');
  });
});
