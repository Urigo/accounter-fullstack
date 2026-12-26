import type { ReactElement } from 'react';
import { useTheme } from 'next-themes';
import { cn } from '@/lib/utils.js';
import { useInView } from '../public/use-in-view.js';
import { useLandingContent } from './landing-i18n.js';
import {
  SCREEN_SIZE,
  SCREEN_SIZES_ATTRIBUTE,
  SCREEN_WIDTHS,
  screenUrl,
  type ScreenName,
  type ScreenTheme,
} from './landing-screens.js';

/**
 * A screenshot of the app, in the page's language and in the theme that is showing.
 *
 * One `<img>`, whose file follows the theme: the other theme's picture is never fetched. The
 * browser picks the narrower or the wider file by the width it draws and the display's density,
 * and the `width` and `height` keep the picture's place before it arrives, so nothing below it
 * moves. None of them is what a visitor reads first (the hero's words and its drawn example are),
 * so they all load lazily: when the page is scrolled near them.
 */
export function LandingScreen({
  name,
  className,
  centered = false,
  reveal = false,
}: {
  name: ScreenName;
  className?: string;
  centered?: boolean;
  /** Opens from the middle as the screenshot is scrolled to. The hero drives its own opening. */
  reveal?: boolean;
}): ReactElement {
  const { lang, content } = useLandingContent();
  const { resolvedTheme } = useTheme();
  const theme: ScreenTheme = resolvedTheme === 'dark' ? 'dark' : 'light';
  const { alt, caption } = content.screens[name];
  const { ref, inView } = useInView<HTMLElement>();

  return (
    <figure
      ref={ref}
      className={cn(className, reveal && 'pub-shot-reveal', reveal && inView && 'is-in')}
      data-screen={name}
    >
      <div className="pub-shot-frame overflow-hidden rounded-[24px] border border-[var(--pub-line)] bg-[var(--pub-card-solid)] p-1.5 shadow-[0_2px_4px_rgb(10_13_18/0.04),0_24px_60px_rgb(37_58_120/0.12)]">
        <img
          src={screenUrl(name, lang, theme, SCREEN_WIDTHS[0])}
          srcSet={SCREEN_WIDTHS.map(
            width => `${screenUrl(name, lang, theme, width)} ${width}w`,
          ).join(', ')}
          sizes={SCREEN_SIZES_ATTRIBUTE}
          width={SCREEN_SIZE.width}
          height={SCREEN_SIZE.height}
          alt={alt}
          loading="lazy"
          decoding="async"
          className="block h-auto w-full rounded-[18px]"
        />
      </div>
      <figcaption className={cn('pub-caption mt-3', centered && 'text-center')}>
        {caption} {content.screenNote}
      </figcaption>
    </figure>
  );
}
