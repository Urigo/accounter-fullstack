import type { ReactElement } from 'react';
import { ACCESS_REQUEST_EMAIL } from '@/lib/access-request.js';
import { BrandIcon, GITHUB_MARK } from './landing-brand-icons.js';
import { GITHUB_URL } from './landing-content.js';
import { useLandingContent } from './landing-i18n.js';
import { publicPath, TOPIC_IDS, TOPIC_SEO } from './landing-seo.js';
import { Ltr } from './landing-ui.js';

const GUILD_URL = 'https://the-guild.dev';

export function LandingFooter(): ReactElement {
  const { lang, content } = useLandingContent();
  const { footer } = content;

  return (
    <footer className="bg-hc-canvas text-hc-fg">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-10 sm:px-6 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <img src="/icons/accounter-logo.svg" alt="" className="size-5 dark:invert" />
            <span className="font-hc-serif text-lg">Accounter</span>
          </div>
          <p className="hc-body-dense mt-2 text-hc-fg-2">{footer.tagline}</p>
        </div>

        <div className="hc-body-dense flex flex-wrap items-center gap-x-6 gap-y-3 text-hc-fg-2">
          {TOPIC_IDS.map(topic => (
            <a
              key={topic}
              href={publicPath({ lang, topic })}
              className="hc-focus rounded-hc-sm transition-colors hover:text-hc-fg"
            >
              {TOPIC_SEO[lang][topic].label}
            </a>
          ))}
          <a
            href={`mailto:${ACCESS_REQUEST_EMAIL}`}
            className="hc-focus rounded-hc-sm transition-colors hover:text-hc-fg"
          >
            <Ltr>{ACCESS_REQUEST_EMAIL}</Ltr>
          </a>
          <a
            href={GITHUB_URL}
            target="_blank"
            rel="noreferrer"
            className="hc-focus flex items-center gap-2 rounded-hc-sm transition-colors hover:text-hc-fg"
          >
            <BrandIcon mark={GITHUB_MARK} className="size-5 fill-current" />
            GitHub
          </a>
          <a
            href={GUILD_URL}
            target="_blank"
            rel="noreferrer"
            className="hc-focus flex items-center gap-2 rounded-hc-sm transition-colors hover:text-hc-fg"
          >
            {footer.maintainedBy}
            {/* The mark is white: inverted on the light page, as it is on the dark one. */}
            <img
              src="/icons/guild-logo.svg"
              alt="The Guild"
              className="size-5 invert dark:invert-0"
            />
          </a>
        </div>
      </div>
    </footer>
  );
}
