import type { ReactElement, ReactNode } from 'react';
import type { VariantProps } from 'class-variance-authority';
import type { LucideIcon } from 'lucide-react';
import { Badge, type badgeVariants } from '@/components/ui/badge.js';
import { formatMonthYear } from '../../helpers/dates.js';
import { t } from '../../i18n/index.js';

export interface EntityPageHeaderBadge {
  label: string;
  variant?: NonNullable<VariantProps<typeof badgeVariants>['variant']>;
}

export interface EntityPageHeaderFact {
  label: string;
  value: ReactNode;
}

/** The status badge every entity page starts with */
export function activeStatusBadge(isActive: boolean): EntityPageHeaderBadge {
  return isActive
    ? { label: t('Active'), variant: 'secondary' }
    : { label: t('Inactive'), variant: 'destructive' };
}

/** The month the entity was created in */
export function sinceFact(createdAt: Date | string): EntityPageHeaderFact {
  return { label: t('Since'), value: formatMonthYear(new Date(createdAt)) };
}

export interface EntityPageHeaderProps {
  icon: LucideIcon;
  title: string;
  badges?: EntityPageHeaderBadge[];
  subtitle?: ReactNode;
  /** Key-value pairs shown at the end of the header (hidden on small screens) */
  facts?: EntityPageHeaderFact[];
}

/** The sticky header shared by the entity pages: icon, title, badges and a few key facts */
export function EntityPageHeader({
  icon: Icon,
  title,
  badges = [],
  subtitle,
  facts = [],
}: EntityPageHeaderProps): ReactElement {
  return (
    <header className="sticky top-0 z-50 w-full border-b border-border bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-card/60">
      <div className="container mx-auto px-4 md:px-6 lg:px-8 max-w-7xl">
        <div className="flex min-h-16 items-center justify-between gap-4 py-2">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-accent">
              <Icon className="h-5 w-5 text-accent-foreground" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-lg font-semibold text-foreground">{title}</h1>
                {badges.map(({ label, variant }) => (
                  <Badge key={label} variant={variant}>
                    {label}
                  </Badge>
                ))}
              </div>
              {subtitle && <p className="text-sm text-muted-foreground truncate">{subtitle}</p>}
            </div>
          </div>

          {facts.length > 0 && (
            <div data-testid="entity-facts" className="hidden md:flex items-center gap-6 text-sm">
              {facts.map(({ label, value }) => (
                <div key={label} data-testid="entity-fact" className="text-end">
                  <p className="text-muted-foreground">{label}</p>
                  <p className="font-medium text-foreground">{value}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
