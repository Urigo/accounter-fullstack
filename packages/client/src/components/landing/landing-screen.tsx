import type { ReactElement } from 'react';
import { useTheme } from 'next-themes';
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
}: {
  name: ScreenName;
  className?: string;
}): ReactElement {
  const { lang, content } = useLandingContent();
  const { resolvedTheme } = useTheme();
  const theme: ScreenTheme = resolvedTheme === 'dark' ? 'dark' : 'light';
  const { alt, caption } = content.screens[name];

  return (
    <figure className={className} data-screen={name}>
      <div className="overflow-hidden rounded-hc-lg bg-hc-raised shadow-hc-panel inset-ring inset-ring-hc-line">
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
          className="block h-auto w-full"
        />
      </div>
      <figcaption className="hc-body-dense mt-3 text-hc-fg-3">
        {caption} {content.screenNote}
      </figcaption>
    </figure>
  );
}
