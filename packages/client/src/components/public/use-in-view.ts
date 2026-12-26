import { useEffect, useRef, useState, type RefObject } from 'react';

/**
 * Tracks whether an element has come into view, for the few scroll moments that earn a movement
 * (the trust grid, the product screenshots and the example conversation). It is progressive:
 * without JavaScript the CSS states never hide anything, with reduced motion the element is
 * marked in view straight away, and without IntersectionObserver it is shown immediately.
 */
export function useInView<T extends Element>({ once = true }: { once?: boolean } = {}): {
  ref: RefObject<T | null>;
  inView: boolean;
} {
  const ref = useRef<T | null>(null);
  const [inView, setInView] = useState(false);

  useEffect(() => {
    const node = ref.current;
    if (!node) {
      return;
    }
    const calm =
      document.documentElement.classList.contains('pub-calm') ||
      (typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    if (calm || typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }

    const observer = new IntersectionObserver(
      entries => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setInView(true);
            if (once) {
              observer.disconnect();
            }
          } else if (!once) {
            setInView(false);
          }
        }
      },
      { threshold: 0.18, rootMargin: '0px 0px -8% 0px' },
    );
    observer.observe(node);
    return (): void => observer.disconnect();
  }, [once]);

  return { ref, inView };
}
