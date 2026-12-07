import type { ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';

/**
 * A React root whose renders sit inside a router. Tree rows link each entity to its own page, and a
 * router `Link` throws when no router is above it.
 */
export function createRouterRoot(container: Element): Root {
  const root = createRoot(container);
  return {
    render: (children: ReactNode) => root.render(<MemoryRouter>{children}</MemoryRouter>),
    unmount: () => root.unmount(),
  };
}
