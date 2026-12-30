import { Suspense, type ReactElement } from 'react';
import { Await } from 'react-router';
import { t } from '../i18n/index.js';

/** The business's name once it has arrived, and "Business" until then or when it can't be read. */
export function BusinessNameCrumb({ name }: { name: Promise<string | null> }): ReactElement {
  return (
    <Suspense fallback={t('Business')}>
      <Await resolve={name}>{resolved => resolved ?? t('Business')}</Await>
    </Suspense>
  );
}
