import type { ReactElement, ReactNode } from 'react';
import { DisplayHeading, Lede, Ltr, SectionShell, type PublicTone } from '../public/primitives.js';
import type { SectionHeadingContent } from './landing-content.js';

export { Ltr };

export function LandingSection({
  id,
  tone,
  className,
  containerClassName,
  children,
  'aria-labelledby': labelledBy,
}: {
  id?: string;
  tone: PublicTone;
  className?: string;
  containerClassName?: string;
  children: ReactNode;
  'aria-labelledby'?: string;
}): ReactElement {
  return (
    <SectionShell
      id={id}
      tone={tone}
      className={className}
      containerClassName={containerClassName}
      aria-labelledby={labelledBy}
    >
      {children}
    </SectionShell>
  );
}

export function LandingIntro({
  heading,
  className,
  align = 'start',
  children,
}: {
  heading: SectionHeadingContent;
  className?: string;
  align?: 'start' | 'center';
  children?: ReactNode;
}): ReactElement {
  return (
    <div
      className={[
        'max-w-3xl',
        align === 'center' ? 'mx-auto text-center' : '',
        className ?? '',
      ].join(' ')}
    >
      <DisplayHeading as="h2" size="h2">
        {heading.title}
      </DisplayHeading>
      {heading.description ? (
        <Lede className={align === 'center' ? 'mx-auto mt-5 max-w-2xl' : 'mt-5 max-w-2xl'}>
          {heading.description}
        </Lede>
      ) : null}
      {children}
    </div>
  );
}
