import { useEffect, type ReactElement, type ReactNode } from 'react';
import { LandingFooter } from './landing-footer.js';
import { useLandingContent } from './landing-i18n.js';
import { LandingNav } from './landing-nav.js';
import './landing.css';

export function usePageScroll(): void {
  // The app shell locks scrolling on `.dashboard` screens via `h-screen overflow-clip`,
  // and the base styles leave whatever the previous route set. Make sure a
  // full-page document scrolls normally when this route takes over.
  useEffect(() => {
    const { overflow } = document.body.style;
    document.body.style.overflow = 'auto';
    return () => {
      document.body.style.overflow = overflow;
    };
  }, []);
}

/** What the public pages share: the direction, the ground, the bar on top and the footer. */
export function PublicDocument({ children }: { children: ReactNode }): ReactElement {
  const { lang, content } = useLandingContent();

  return (
    <div
      dir={content.dir}
      lang={lang}
      className="min-h-screen bg-hc-canvas font-hc-sans tracking-normal text-hc-fg antialiased"
    >
      <LandingNav />
      <main>{children}</main>
      <LandingFooter />
    </div>
  );
}
