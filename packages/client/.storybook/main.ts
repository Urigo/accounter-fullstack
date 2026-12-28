import type { StorybookConfig } from '@storybook/react-vite';

/**
 * Plugins of the client's `vite.config.ts` (which Storybook builds with) that only concern the
 * app's own page. Storybook's page has none of the app's routes, so `preload-route-chunks` stops
 * its build, and it makes no requests to the API or Auth0 to connect to in advance. It is not the
 * landing page either, and has no slot for that page's head (`landing-head`). The app's security
 * headers would keep Storybook's own scripts from running.
 */
const APP_PAGE_PLUGINS = new Set([
  'accounter:preload-route-chunks',
  'accounter:preconnect-hints',
  'accounter:landing-head',
  'accounter:security-headers',
]);

const config: StorybookConfig = {
  framework: '@storybook/react-vite',
  stories: ['../src/**/*.stories.@(ts|tsx)'],
  // `@storybook/addon-vitest` (which would run these stories as browser tests in CI) is
  // deliberately absent: as of 10.6.0 it peer-requires vitest ^3 || ^4 and this repo is on
  // vitest 5. Stories are exercised in CI through portable stories instead — see
  // `src/__tests__/stories.test.tsx`. Revisit once the addon supports vitest 5.
  addons: ['@storybook/addon-a11y'],
  viteFinal: viteConfig => ({
    ...viteConfig,
    plugins: viteConfig.plugins?.filter(
      plugin => !(plugin && 'name' in plugin && APP_PAGE_PLUGINS.has(plugin.name)),
    ),
  }),
};

export default config;
