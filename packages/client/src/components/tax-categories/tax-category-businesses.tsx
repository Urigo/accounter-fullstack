import type { ReactElement } from 'react';
import { Link } from 'react-router-dom';
import { cn } from '@/lib/utils.js';
import { ROUTES } from '@/router/routes.js';
import { t } from '../../i18n/index.js';

interface Props {
  businesses: readonly { id: string; name: string }[];
  /** Merged over the list's classes; the default indent suits an expanded table row. */
  className?: string;
}

/** The businesses a tax category is the default for, each linking to its page. */
export const TaxCategoryBusinesses = ({ businesses, className }: Props): ReactElement => {
  if (businesses.length === 0) {
    return (
      <span className="text-sm text-muted-foreground">{t('No businesses use this default')}</span>
    );
  }

  return (
    // `list-outside` markers keep a wrapped long name indented under its own
    // first line, so a line break cannot be mistaken for the next business.
    <ul
      className={cn(
        'list-disc list-outside space-y-1 py-1 ps-12 marker:text-muted-foreground',
        className,
      )}
    >
      {businesses.map(business => (
        <li key={business.id} className="ps-1">
          <Link
            to={ROUTES.BUSINESSES.DETAIL(business.id)}
            target="_blank"
            rel="noopener noreferrer"
            className="text-sm font-medium text-blue-600 hover:underline"
          >
            {business.name}
          </Link>
        </li>
      ))}
    </ul>
  );
};
