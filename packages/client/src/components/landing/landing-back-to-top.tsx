import { useEffect, useState, type ReactElement } from 'react';
import { ArrowUp } from 'lucide-react';
import { useLandingContent } from './landing-i18n.js';

/** Appears once the visitor is past the hero and returns to the top, smoothly unless motion is off. */
export function LandingBackToTop(): ReactElement {
  const { content } = useLandingContent();
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const onScroll = (): void => setShown(window.scrollY > 700);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return (): void => window.removeEventListener('scroll', onScroll);
  }, []);

  const goUp = (): void => {
    const calm =
      document.documentElement.classList.contains('pub-calm') ||
      (typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    window.scrollTo({ top: 0, behavior: calm ? 'auto' : 'smooth' });
  };

  return (
    <button
      type="button"
      aria-label={content.nav.backToTop}
      title={content.nav.backToTop}
      tabIndex={shown ? 0 : -1}
      onClick={goUp}
      className={`pub-to-top fixed end-5 bottom-5 z-40 inline-flex size-11 items-center justify-center rounded-full border border-[var(--pub-line)] bg-[var(--pub-bg)] text-[var(--pub-fg)] shadow-[0_2px_4px_rgb(10_13_18/0.05),0_12px_28px_rgb(37_58_120/0.12)] sm:end-6 sm:bottom-6 ${
        shown ? 'is-shown' : 'is-tucked'
      }`}
    >
      <ArrowUp className="size-5" aria-hidden="true" />
    </button>
  );
}
