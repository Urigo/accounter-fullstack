import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Building2 } from 'lucide-react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  activeStatusBadge,
  EntityPageHeader,
  sinceFact,
  type EntityPageHeaderProps,
} from '../entity-page-header.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('EntityPageHeader', () => {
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

  const render = (props: Partial<EntityPageHeaderProps> = {}): void =>
    act(() => root.render(<EntityPageHeader icon={Building2} title="Acme Ltd" {...props} />));

  const text = (selector: string): string[] =>
    [...container.querySelectorAll(selector)].map(element => element.textContent ?? '');

  it('renders the title as the page heading, with the subtitle under it', () => {
    render({ subtitle: 'Business ID: business-1' });

    expect(text('h1')).toEqual(['Acme Ltd']);
    expect(container.textContent).toContain('Business ID: business-1');
  });

  it('renders the badges next to the title, in order', () => {
    render({
      badges: [
        { label: 'Active', variant: 'secondary' },
        { label: 'Admin', variant: 'outline' },
        { label: 'Client', variant: 'outline' },
      ],
    });

    expect(text('[data-slot="badge"]')).toEqual(['Active', 'Admin', 'Client']);
  });

  it('renders no subtitle paragraph when there is no subtitle', () => {
    render();

    expect(container.querySelector('p')).toBeNull();
  });

  it('renders no badges when there are none', () => {
    render();

    expect(container.querySelector('[data-slot="badge"]')).toBeNull();
  });

  it('shows each fact with its label and value, in order', () => {
    render({
      facts: [
        { label: 'Tax ID', value: '515151515' },
        { label: 'Since', value: 'Mar 2023' },
      ],
    });

    expect(text('[data-testid="entity-fact"]')).toEqual(['Tax ID515151515', 'SinceMar 2023']);
  });

  it('leaves the facts block out when the list is empty', () => {
    render({ facts: [] });

    expect(container.querySelector('[data-testid="entity-facts"]')).toBeNull();
    expect(container.querySelector('[data-testid="entity-fact"]')).toBeNull();
  });
});

describe('activeStatusBadge', () => {
  it('is a secondary Active badge for an active entity', () => {
    expect(activeStatusBadge(true)).toEqual({ label: 'Active', variant: 'secondary' });
  });

  it('is a destructive Inactive badge for an inactive entity', () => {
    expect(activeStatusBadge(false)).toEqual({ label: 'Inactive', variant: 'destructive' });
  });
});

describe('sinceFact', () => {
  it('shows the creation month and year', () => {
    expect(sinceFact(new Date(2023, 2, 15))).toEqual({ label: 'Since', value: 'Mar 2023' });
  });
});
