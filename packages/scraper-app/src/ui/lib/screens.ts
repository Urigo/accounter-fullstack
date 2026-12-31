import { useEffect, useState } from 'react';

export const SCREENS = ['run', 'sources', 'businesses', 'history', 'settings'] as const;
export type Screen = (typeof SCREENS)[number];

/** The address of a screen, for links to it. */
export function screenHref(screen: Screen): string {
  return `#/${screen}`;
}

function readScreen(): Screen {
  const name = window.location.hash.replace(/^#\/?/, '');
  return SCREENS.find(screen => screen === name) ?? 'run';
}

/** The screen the address names, so a reload stays on it and the back button works. */
export function useScreen(): Screen {
  const [screen, setScreen] = useState(readScreen);

  useEffect(() => {
    const onChange = () => setScreen(readScreen());
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);

  return screen;
}
