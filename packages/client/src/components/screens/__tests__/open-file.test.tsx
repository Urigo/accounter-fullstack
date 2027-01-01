import { render, screen } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, expect, it, vi } from 'vitest';
import { ROUTES } from '../../../router/routes.js';
import { OpenFilePage } from '../open-file.js';

afterEach(() => vi.restoreAllMocks());

it.each([
  ['0197f0a0-1111-7000-8000-000000000001', '0197f0a0-1111-7000-8000-000000000001'],
  ['..%2Fgraphql?query=x', '..%2Fgraphql'],
])('leads on to the file at the API, and nowhere else: %s', async (written, asked) => {
  const replace = vi.spyOn(window.location, 'replace').mockImplementation(() => {});
  const router = createMemoryRouter([{ path: ROUTES.FILE(), element: <OpenFilePage /> }], {
    initialEntries: [ROUTES.FILE(written)],
  });
  render(<RouterProvider router={router} />);

  const address = `http://localhost:4000/files/${asked}`;
  expect(replace).toHaveBeenCalledExactlyOnceWith(address);
  // For a file that the browser downloads, which leaves the page where it is.
  const again = screen.getByRole<HTMLAnchorElement>('link', { name: 'Open it again' });
  expect(again.href).toBe(address);
});
