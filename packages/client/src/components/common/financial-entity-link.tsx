import { type ReactElement, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { cn } from '@/lib/utils.js';
import { getFinancialEntityHref, type FinancialEntityRef } from '@/router/routes.js';

type Props = {
  entity: FinancialEntityRef & { name?: string | null };
  /** Defaults to the entity's name. */
  children?: ReactNode;
  /** Merged with the base classes, e.g. the ledger cell's `line-through`. */
  className?: string;
  /** Opens the page in a new tab. Defaults to true: every table cell that links an entity does. */
  newTab?: boolean;
};

/**
 * A link to a financial entity's own page: a tax category's page for a tax category, the business
 * page for everything else. Use it wherever an entity can be a tax category, instead of linking
 * `ROUTES.BUSINESSES.DETAIL` by hand.
 */
export const FinancialEntityLink = ({
  entity,
  children,
  className,
  newTab = true,
}: Props): ReactElement => (
  <Link
    to={getFinancialEntityHref(entity)}
    {...(newTab ? { target: '_blank', rel: 'noreferrer' } : {})}
    onClick={event => event.stopPropagation()}
    className={cn('inline-flex items-center font-semibold', className)}
  >
    {children ?? entity.name}
  </Link>
);
