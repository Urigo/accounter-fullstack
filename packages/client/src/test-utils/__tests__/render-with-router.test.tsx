import { useState, type ReactElement } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { renderWithRouter } from '../render-with-router.js';

function LocationProbe(): ReactElement {
  const { pathname, search } = useLocation();
  return <span>{`${pathname}${search}`}</span>;
}

function Counter(): ReactElement {
  const [count] = useState(() => Math.random());
  return <span data-count={count} />;
}

describe('renderWithRouter', () => {
  it('renders inside a router, into a container attached to the document', () => {
    const { container } = renderWithRouter(<Link to="/businesses/b-1">Acme</Link>);

    expect(container.isConnected).toBe(true);
    expect(container.querySelector('a')!.getAttribute('href')).toBe('/businesses/b-1');
  });

  it('starts at "/" by default, or at the given entry', () => {
    expect(renderWithRouter(<LocationProbe />).container.textContent).toBe('/');
    expect(
      renderWithRouter(<LocationProbe />, { initialEntries: ['/charges?page=2'] }).container
        .textContent,
    ).toBe('/charges?page=2');
  });

  it('rerenders in the same tree, keeping component state', () => {
    const { container, rerender } = renderWithRouter(<Counter />);
    const before = container.querySelector('span')!.dataset['count'];

    rerender(<Counter />);

    expect(container.querySelector('span')!.dataset['count']).toBe(before);
  });

  it('unmounts and detaches the container', () => {
    const { container, unmount } = renderWithRouter(<LocationProbe />);

    unmount();

    expect(container.isConnected).toBe(false);
    expect(container.textContent).toBe('');
    // A second unmount (the after-test cleanup) is a no-op.
    expect(() => unmount()).not.toThrow();
  });

  describe('after each test', () => {
    let fromPreviousTest: HTMLDivElement | undefined;

    it('renders a tree', () => {
      fromPreviousTest = renderWithRouter(<LocationProbe />).container;
    });

    it('has unmounted the previous test\'s tree', () => {
      expect(fromPreviousTest!.isConnected).toBe(false);
      expect(fromPreviousTest!.textContent).toBe('');
    });
  });
});
