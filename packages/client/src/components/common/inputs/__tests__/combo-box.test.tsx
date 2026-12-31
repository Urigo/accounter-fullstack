// @vitest-environment happy-dom
import { act, createRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ComboBox } from '../combo-box.js';

const DATA = [
  { value: 'rd', label: 'Research & Development' },
  { value: 'marketing', label: 'Marketing' },
];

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
  const found = container.querySelector('button');
  if (!found) {
    throw new Error('no trigger button rendered');
  }
  return found;
}

describe('ComboBox error wiring', () => {
  it('points the trigger at the error text and marks it invalid', () => {
    act(() => {
      root.render(<ComboBox data={DATA} value={null} error="Tax category is required" />);
    });

    const message = container.querySelector('p');
    expect(message?.textContent).toBe('Tax category is required');
    expect(message?.id).toBeTruthy();
    expect(trigger().getAttribute('aria-describedby')).toBe(message?.id);
    expect(trigger().getAttribute('aria-invalid')).toBe('true');
  });

  it('sets neither attribute when there is no error', () => {
    act(() => {
      root.render(<ComboBox data={DATA} value={null} />);
    });

    expect(container.querySelector('p')).toBeNull();
    expect(trigger().getAttribute('aria-describedby')).toBeNull();
    expect(trigger().getAttribute('aria-invalid')).toBeNull();
  });

  it('associates the label with the trigger', () => {
    act(() => {
      root.render(<ComboBox data={DATA} value={null} label="Tax category" />);
    });

    const label = container.querySelector('label');
    expect(label?.textContent).toBe('Tax category');
    expect(label?.getAttribute('for')).toBe(trigger().id);
  });
});

describe('ComboBox trigger layout', () => {
  it('lays the value out left with the chevron on the right', () => {
    act(() => {
      root.render(<ComboBox data={DATA} value="marketing" />);
    });

    const classes = trigger().className;
    expect(classes).toContain('justify-between');
    // The Button base sets justify-center; tailwind-merge must resolve in our favour.
    expect(classes).not.toContain('justify-center');

    // Value first, chevron last.
    const [first] = [...trigger().children];
    expect(first.tagName).toBe('SPAN');
    expect(first.textContent).toBe('Marketing');
    expect(trigger().lastElementChild?.tagName.toLowerCase()).toBe('svg');
  });

  it('keeps its layout classes when a parent passes className', () => {
    // PopoverTrigger/DrawerTrigger pass `className` down via asChild. Spreading it last used
    // to replace the trigger's own classes outright, which silently dropped the alignment.
    act(() => {
      root.render(<ComboBox data={DATA} value="marketing" />);
    });

    // The rendered trigger carries PopoverTrigger's width classes *and* our alignment.
    expect(trigger().className).toContain('w-full');
    expect(trigger().className).toContain('justify-between');
  });
});

/**
 * Every call site spreads react-hook-form's `field` object straight in, so whatever the
 * component does not declare is silently dropped. `ref` and `onBlur` used not to be
 * declared, which cost the field its touched state, its `onBlur`-mode validation and the
 * node `shouldFocusError` needs after a failed submit.
 */
describe('ComboBox react-hook-form wiring', () => {
  it('forwards a ref to the trigger without displacing the popover trigger', () => {
    const ref = createRef<HTMLButtonElement>();
    act(() => {
      root.render(<ComboBox data={DATA} value={null} ref={ref} />);
    });

    expect(ref.current).toBe(trigger());
    // Radix composes its own ref with the child's, so the popover must still work.
    act(() => trigger().click());
    expect(document.querySelector('[data-slot="command-list"]')).not.toBeNull();
  });

  it('calls onBlur when the trigger loses focus', () => {
    let blurs = 0;
    act(() => {
      root.render(
        <ComboBox
          data={DATA}
          value={null}
          onBlur={(): void => {
            blurs += 1;
          }}
        />,
      );
    });

    act(() => {
      trigger().focus();
      trigger().blur();
    });
    expect(blurs).toBe(1);
  });
});

/**
 * Searching (issue #4893). Options are keyed by UUID in real use, so the search must look at
 * labels only, ignore letter case, and keep the best matches in view as the query changes.
 */
describe('ComboBox search', () => {
  const ENTITIES = [
    { value: '3f2a8c1e-0000-4000-8000-00000000abcd', label: 'Google Ltd' },
    { value: '9b1d4e7a-0000-4000-8000-000000000002', label: 'amazon web services' },
    { value: 'c0ffee00-0000-4000-8000-000000000003', label: 'Shufersal' },
    { value: 'deadbeef-0000-4000-8000-000000000004', label: 'Bezeq', description: 'Telecom' },
  ];

  function open(): void {
    act(() => {
      root.render(<ComboBox data={ENTITIES} value={null} />);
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

  it('searches descriptions', () => {
    open();
    type('TELECOM');
    expect(visibleLabels()).toEqual(['Bezeq']);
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

  it('selects the clicked option by its value', () => {
    const changes: Array<string | null> = [];
    act(() => {
      root.render(
        <ComboBox
          data={ENTITIES}
          value={null}
          onChange={(value): void => {
            changes.push(value);
          }}
        />,
      );
    });
    act(() => trigger().click());
    type('bez');
    const item = document.querySelector<HTMLElement>('[cmdk-item]');
    act(() => item?.click());
    expect(changes).toEqual(['deadbeef-0000-4000-8000-000000000004']);
  });

  /**
   * cmdk sorts by score using the items' *current* DOM order and skips sorting on an empty
   * search, so with tied scores the order used to depend on what had been typed before. The
   * earlier query must keep every item matched (so none unmounts and gets re-inserted by React
   * in data order) while reordering them.
   */
  it('keeps tied results in data order regardless of earlier searches', () => {
    const TIED = [
      { value: 'd', label: 'Delta ltd' },
      { value: 'a', label: 'Alpha ltd' },
      { value: 'c', label: 'Charlie ltd' },
    ];
    act(() => {
      root.render(<ComboBox data={TIED} value={null} />);
    });
    act(() => trigger().click());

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
});

describe('ComboBox clearing', () => {
  function clearItem(): HTMLElement | null {
    return document.querySelector<HTMLElement>('[data-combo-box-clear]');
  }

  it('offers a clear item while a value is selected, and emits null', () => {
    const changes: Array<string | null> = [];
    act(() => {
      root.render(
        <ComboBox
          data={DATA}
          value="marketing"
          clearable
          onChange={(value): void => {
            changes.push(value);
          }}
        />,
      );
    });
    act(() => trigger().click());
    expect(clearItem()?.textContent).toBe('Clear selection');
    act(() => clearItem()?.click());
    expect(changes).toEqual([null]);
  });

  it('uses a custom clear label', () => {
    act(() => {
      root.render(<ComboBox data={DATA} value="marketing" clearable clearLabel="Remove" />);
    });
    act(() => trigger().click());
    expect(clearItem()?.textContent).toBe('Remove');
  });

  it('offers no clear item with nothing selected, or when not clearable', () => {
    act(() => {
      root.render(<ComboBox data={DATA} value={null} clearable />);
    });
    act(() => trigger().click());
    expect(clearItem()).toBeNull();

    act(() => {
      root.render(<ComboBox data={DATA} value="marketing" />);
    });
    expect(clearItem()).toBeNull();
  });
});

describe('ComboBox creating', () => {
  function input(): HTMLInputElement {
    const found = document.querySelector<HTMLInputElement>('[cmdk-input]');
    if (!found) {
      throw new Error('no search input rendered');
    }
    return found;
  }

  function type(text: string): void {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    act(() => {
      setter?.call(input(), text);
      input().dispatchEvent(new Event('input', { bubbles: true }));
    });
  }

  function createItem(): HTMLElement | null {
    return document.querySelector<HTMLElement>('[data-combo-box-create]');
  }

  it('offers to create the trimmed search text, and closes the list on selecting it', () => {
    const created: string[] = [];
    const changes: Array<string | null> = [];
    act(() => {
      root.render(
        <ComboBox
          data={DATA}
          value={null}
          onChange={(value): void => {
            changes.push(value);
          }}
          onCreate={(search): void => {
            created.push(search);
          }}
        />,
      );
    });
    act(() => trigger().click());
    expect(createItem()).toBeNull();

    type('  Office supplies ');
    expect(createItem()?.textContent).toBe('Create "Office supplies"');
    // the create item stands in for the empty state
    expect(document.body.textContent).not.toContain('No results found.');

    act(() => createItem()?.click());
    expect(created).toEqual(['Office supplies']);
    expect(changes).toEqual([]);
    expect(document.querySelector('[cmdk-input]')).toBeNull();
  });

  it('lists the create item after partial matches', () => {
    act(() => {
      root.render(<ComboBox data={DATA} value={null} onCreate={(): void => {}} />);
    });
    act(() => trigger().click());
    type('Market');
    const items = [...document.querySelectorAll('[cmdk-item]')];
    expect(items.map(item => item.textContent)).toEqual(['Marketing', 'Create "Market"']);
  });

  it('does not offer to create an exact (case-insensitive) match, or without onCreate', () => {
    act(() => {
      root.render(<ComboBox data={DATA} value={null} onCreate={(): void => {}} />);
    });
    act(() => trigger().click());
    type('marketing');
    expect(createItem()).toBeNull();

    act(() => {
      root.render(<ComboBox data={DATA} value={null} />);
    });
    type('Office supplies');
    expect(createItem()).toBeNull();
  });

  it('uses a custom create label', () => {
    act(() => {
      root.render(
        <ComboBox
          data={DATA}
          value={null}
          onCreate={(): void => {}}
          createLabel={(search): string => `New tax category "${search}"`}
        />,
      );
    });
    act(() => trigger().click());
    type('Office');
    expect(createItem()?.textContent).toBe('New tax category "Office"');
  });
});
