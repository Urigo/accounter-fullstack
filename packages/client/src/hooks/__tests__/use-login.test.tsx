import { act, type ReactElement } from 'react';
import { Route, Routes, useLocation } from 'react-router';
import { expect, it } from 'vitest';
import { ROUTES } from '../../router/routes.js';
import { renderWithRouter } from '../../test-utils/render-with-router.js';
import { useLogin } from '../use-login.js';

function Button(): ReactElement {
  const login = useLogin();
  return <button onClick={() => void login({ returnTo: '/reports/vat' })}>Sign in</button>;
}

function Login(): ReactElement {
  return <output>{JSON.stringify(useLocation().state)}</output>;
}

it('opens the sign-in screen, which knows where the person was going', async () => {
  const { container } = renderWithRouter(
    <Routes>
      <Route path="/" element={<Button />} />
      <Route path={ROUTES.LOGIN} element={<Login />} />
    </Routes>,
  );

  await act(async () => container.querySelector('button')!.click());

  expect(container.textContent).toBe('{"returnTo":"/reports/vat"}');
});
