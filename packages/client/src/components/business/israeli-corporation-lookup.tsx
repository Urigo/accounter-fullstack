import { useEffect, useState, type ReactElement, type ReactNode } from 'react';
import { BadgeCheck, CircleAlert, Landmark, MapPin, SearchX, WandSparkles } from 'lucide-react';
import { graphql } from 'react-relay';
import { Badge } from '@/components/ui/badge.js';
import { Button } from '@/components/ui/button.js';
import { Spinner } from '@/components/ui/spinner.js';
import { formatTimelessDate } from '@/helpers/dates.js';
import { isValidIsraeliId, normalizeIsraeliId } from '@/helpers/israeli-id.js';
import { cn } from '@/lib/utils.js';
import { useSectionQuery } from '@/relay/section-query.js';
import { t } from '../../i18n/index.js';
import type { IsraeliCorporationLookupQuery } from '../../relay/__generated__/IsraeliCorporationLookupQuery.graphql.js';

const israeliCorporationLookupQuery = graphql`
  query IsraeliCorporationLookupQuery($corporationNumber: String!) {
    israeliCorporation(corporationNumber: $corporationNumber) {
      id
      kind
      name
      englishName
      status
      subStatus
      corporationType
      contactType
      limitType
      purpose
      registrationDate
      lastAnnualReport
      isGovernmental
      violations
      address {
        street
        houseNumber
        city
        zipCode
        country
      }
    }
  }
`;

const LOOKUP_DEBOUNCE_MS = 500;
/** What the registries call an active corporation; an active non-profit is "registered" */
const ACTIVE_STATUSES: ReadonlySet<string | null | undefined> = new Set(['פעילה', 'רשומה']);

type IsraeliCorporation = NonNullable<
  IsraeliCorporationLookupQuery['response']['israeliCorporation']
>;

const FOUND_IN: Record<IsraeliCorporation['kind'], string> = {
  COMPANY: t('Found in the Israeli Corporations Registry'),
  NON_PROFIT: t('Found in the Israeli Non-Profits Registry'),
  PARTNERSHIP: t('Found in the Israeli Partnerships Registry'),
};

const KIND_LABELS: Record<IsraeliCorporation['kind'], string> = {
  COMPANY: t('Company'),
  NON_PROFIT: t('Non-profit'),
  PARTNERSHIP: t('Partnership'),
};

/** Business form fields that can be filled from the registry */
export const REGISTRY_FORM_FIELDS = ['localName', 'address', 'city', 'zipCode'] as const;
export type RegistryFormFields = Partial<Record<(typeof REGISTRY_FORM_FIELDS)[number], string>>;

export function registryToFormFields(corporation: IsraeliCorporation): RegistryFormFields {
  const { street, houseNumber, city, zipCode } = corporation.address ?? {};
  return {
    localName: corporation.name,
    address: [street, houseNumber].filter(Boolean).join(' ') || undefined,
    city: city ?? undefined,
    zipCode: zipCode ?? undefined,
  };
}

function formatAddress(address: IsraeliCorporation['address']): string | null {
  if (!address) {
    return null;
  }
  const streetLine = [address.street, address.houseNumber].filter(Boolean).join(' ');
  const cityLine = [address.city, address.zipCode].filter(Boolean).join(' ');
  return [streetLine, cityLine].filter(Boolean).join(', ') || null;
}

/** Validation feedback for a number we won't look up */
function invalidIdMessage(id: string): string | null {
  if (!/^\d+$/.test(id)) {
    return t('An Israeli company number has digits only.');
  }
  if (id.length < 9) {
    // Still typing
    return null;
  }
  if (id.length > 9) {
    return t('An Israeli company number has 9 digits.');
  }
  if (!isValidIsraeliId(id)) {
    return t("This number's check digit doesn't match — it may contain a typo.");
  }
  return null;
}

function Notice({
  icon,
  tone,
  children,
}: {
  icon: ReactNode;
  tone: 'muted' | 'warning';
  children: ReactNode;
}): ReactElement {
  return (
    <div
      role="status"
      className={cn(
        'md:col-span-2 flex items-start gap-2 rounded-md border px-3 py-2 text-xs',
        tone === 'warning'
          ? 'border-amber-200 bg-amber-50 text-amber-800'
          : 'bg-muted/30 text-muted-foreground',
      )}
    >
      {icon}
      <div>{children}</div>
    </div>
  );
}

function Detail({ label, children }: { label: string; children: ReactNode }): ReactElement {
  return (
    <div>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-medium">{children}</dd>
    </div>
  );
}

function CorporationCard({
  corporation,
  onApply,
}: {
  corporation: IsraeliCorporation;
  onApply?: (fields: RegistryFormFields) => void;
}): ReactElement {
  const isActive = ACTIVE_STATUSES.has(corporation.status);
  const kind = [corporation.contactType, corporation.corporationType, corporation.limitType]
    .filter(Boolean)
    .join(' · ');
  const address = formatAddress(corporation.address);

  return (
    <div className="md:col-span-2 space-y-2 rounded-lg border bg-muted/30 p-3 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="flex min-w-0 items-start gap-2">
          <BadgeCheck className="mt-0.5 size-4 shrink-0 text-green-600" aria-hidden />
          <div className="min-w-0">
            <p className="text-xs text-muted-foreground">{FOUND_IN[corporation.kind]}</p>
            <p className="font-medium">
              <span dir="rtl">{corporation.name}</span>
            </p>
            {corporation.englishName && (
              <p className="truncate text-xs text-muted-foreground">{corporation.englishName}</p>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-1">
          <Badge variant="outline">{KIND_LABELS[corporation.kind]}</Badge>
          {corporation.status && (
            <Badge
              dir="rtl"
              className={cn(
                'border-transparent',
                isActive ? 'bg-green-100 text-green-800' : 'bg-amber-100 text-amber-800',
              )}
            >
              {[corporation.status, corporation.subStatus].filter(Boolean).join(' · ')}
            </Badge>
          )}
          {corporation.isGovernmental && (
            <Badge variant="outline">
              <Landmark aria-hidden />
              {t('Governmental')}
            </Badge>
          )}
          {corporation.violations && (
            <Badge variant="destructive" dir="rtl">
              {corporation.violations}
            </Badge>
          )}
        </div>
      </div>

      <dl className="flex flex-wrap gap-x-6 gap-y-1 text-xs">
        {kind && (
          <Detail label={t('Type')}>
            <span dir="rtl">{kind}</span>
          </Detail>
        )}
        {corporation.registrationDate && (
          <Detail label={t('Registered')}>
            {formatTimelessDate(corporation.registrationDate, 'dd/MM/yyyy')}
          </Detail>
        )}
        {corporation.lastAnnualReport != null && (
          <Detail label={t('Last annual report')}>{corporation.lastAnnualReport}</Detail>
        )}
      </dl>

      {(address || corporation.purpose || onApply) && (
        <div className="flex items-end justify-between gap-3">
          <div className="min-w-0 space-y-0.5 text-xs text-muted-foreground">
            {address && (
              <p className="flex items-center gap-1.5">
                <MapPin className="size-3.5 shrink-0" aria-hidden />
                <span dir="rtl" className="truncate">
                  {address}
                </span>
              </p>
            )}
            {corporation.purpose && (
              <p className="flex gap-1" title={corporation.purpose}>
                <span className="shrink-0">{t('Purpose:')}</span>
                {/* Cut in its own direction, so that a long text loses its end, not its start */}
                <span dir="rtl" className="truncate">
                  {corporation.purpose}
                </span>
              </p>
            )}
          </div>
          {onApply && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="shrink-0"
              onClick={() => onApply(registryToFormFields(corporation))}
            >
              <WandSparkles className="size-3.5" aria-hidden />
              {t('Fill empty fields')}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Looks an Israeli government ID up in the registry it belongs to and shows what it finds.
 * Informational only: neither a miss nor a failed lookup blocks the form.
 */
export function IsraeliCorporationLookup({
  govId,
  onApply,
}: {
  govId?: string | null;
  /** When set, the found card offers to fill the business form's empty fields */
  onApply?: (fields: RegistryFormFields) => void;
}): ReactElement | null {
  const id = normalizeIsraeliId(govId ?? '');
  const invalidMessage = id ? invalidIdMessage(id) : null;
  const lookupId = id.length === 9 && !invalidMessage ? id : null;

  const [debouncedId, setDebouncedId] = useState(lookupId);
  useEffect(() => {
    const timeout = setTimeout(() => {
      setDebouncedId(lookupId);
    }, LOOKUP_DEBOUNCE_MS);
    return () => {
      clearTimeout(timeout);
    };
  }, [lookupId]);

  const [{ data, fetching, error }] = useSectionQuery<IsraeliCorporationLookupQuery>(
    israeliCorporationLookupQuery,
    { corporationNumber: debouncedId ?? '' },
    {
      pause: !debouncedId || debouncedId !== lookupId,
      // The component shows its own notice when the registry can't be reached
      quiet: true,
    },
  );

  if (invalidMessage) {
    return (
      <Notice
        tone="warning"
        icon={<CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />}
      >
        {invalidMessage}
      </Notice>
    );
  }
  if (!lookupId) {
    return null;
  }

  // urql keeps the previous number's data while a new lookup is pending
  const corporation = data?.israeliCorporation;
  const isPending =
    debouncedId !== lookupId ||
    fetching ||
    (!error && data === undefined) ||
    (!!corporation && corporation.id !== lookupId);

  if (isPending) {
    return (
      <Notice tone="muted" icon={<Spinner className="mt-0.5 size-3.5 shrink-0" aria-hidden />}>
        {t('Checking the Israeli registries…')}
      </Notice>
    );
  }
  if (error) {
    return (
      <Notice tone="muted" icon={<CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />}>
        {t("Couldn't reach the Israeli registry right now. You can still save the business.")}
      </Notice>
    );
  }
  if (!corporation) {
    return (
      <Notice tone="warning" icon={<SearchX className="mt-0.5 size-3.5 shrink-0" aria-hidden />}>
        {t(
          "No matching company, partnership or non-profit was found in the Israeli registries. Sole proprietors aren't listed there — you can still save the business.",
        )}
      </Notice>
    );
  }
  return <CorporationCard corporation={corporation} onApply={onApply} />;
}
