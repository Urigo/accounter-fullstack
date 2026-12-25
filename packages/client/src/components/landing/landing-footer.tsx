import type { ReactElement } from 'react';
import { ACCESS_REQUEST_EMAIL } from '@/lib/access-request.js';
import { BrandIcon, GITHUB_MARK } from './landing-brand-icons.js';
import { GITHUB_URL } from './landing-content.js';
import { useLandingContent } from './landing-i18n.js';
import { Ltr } from './landing-ui.js';

const GUILD_URL = 'https://the-guild.dev';

/** A full, quiet footer: brand and licence on one side, a map of the page and the project on the other. */
export function LandingFooter(): ReactElement {
  const { content } = useLandingContent();
  const { footer, nav } = content;
  const linkClass =
    'inline-flex min-h-11 items-center text-sm text-[var(--pub-fg-2)] no-underline transition-colors hover:text-[var(--pub-fg)]';
  const externalLinkClass =
    'inline-flex min-h-11 items-center gap-2 text-sm text-[var(--pub-fg-2)] no-underline transition-colors hover:text-[var(--pub-fg)]';

  return (
    <footer data-pub-tone="ink" className="border-t border-[var(--pub-line)]">
      <div className="pub-container py-14 lg:py-20">
        <div className="grid gap-12 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <a
              href="#top"
              className="inline-flex min-h-11 items-center gap-2.5 rounded-lg no-underline"
            >
              <img
                src="/icons/accounter-logo.svg"
                alt=""
                className="size-7 invert"
                width={28}
                height={28}
              />
              <span className="text-[1.0625rem] font-semibold tracking-[-0.02em] text-[var(--pub-fg)]">
                Accounter
              </span>
            </a>
            <p className="mt-3 max-w-sm text-sm leading-relaxed text-[var(--pub-fg-2)]">
              {footer.tagline}
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-[var(--pub-fg-3)]">
              {footer.maintainedBy}
              <a
                href={GUILD_URL}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-11 items-center gap-1.5 text-[var(--pub-fg-2)] no-underline transition-colors hover:text-[var(--pub-fg)]"
              >
                {/* The mark is white, at home on the ink footer. */}
                <img
                  src="/icons/guild-logo.svg"
                  alt="The Guild"
                  className="size-5"
                  width={20}
                  height={20}
                />
              </a>
            </div>
          </div>

          <nav aria-label={footer.explore} className="lg:col-span-3">
            <p className="text-sm font-semibold text-[var(--pub-fg)]">{footer.explore}</p>
            <ul className="mt-3 grid">
              {nav.sections.map(section => (
                <li key={section.id}>
                  <a href={`#${section.id}`} className={linkClass}>
                    {section.label}
                  </a>
                </li>
              ))}
              <li>
                <a href="#get-started" className={linkClass}>
                  {nav.requestAccess}
                </a>
              </li>
              <li>
                <a href="#faq" className={linkClass}>
                  {footer.faqLink}
                </a>
              </li>
            </ul>
          </nav>

          <nav aria-label={footer.resources} className="lg:col-span-4">
            <p className="text-sm font-semibold text-[var(--pub-fg)]">{footer.resources}</p>
            <ul className="mt-3 grid">
              <li>
                <a href={GITHUB_URL} target="_blank" rel="noreferrer" className={externalLinkClass}>
                  <BrandIcon mark={GITHUB_MARK} className="size-4 fill-current" />
                  GitHub
                </a>
              </li>
              <li>
                <a href="#roadmap" className={linkClass}>
                  {footer.roadmapLink}
                </a>
              </li>
              <li>
                <a href={`mailto:${ACCESS_REQUEST_EMAIL}`} className={linkClass}>
                  <Ltr>{ACCESS_REQUEST_EMAIL}</Ltr>
                </a>
              </li>
            </ul>
          </nav>
        </div>

        <div className="mt-12 flex flex-col gap-2 border-t border-[var(--pub-line)] pt-6 text-xs text-[var(--pub-fg-3)] sm:flex-row sm:items-center sm:justify-between">
          <p>{footer.license}</p>
          <p>
            <Ltr>© {new Date().getFullYear()} Accounter</Ltr>
          </p>
        </div>
      </div>
    </footer>
  );
}
