import { useContext, useState, type ReactElement } from 'react';
import { Building2, ChevronDown } from 'lucide-react';
import { useAfterPageLoad } from '../../hooks/use-after-page-load.js';
import { useMyMemberships } from '../../hooks/use-my-memberships.js';
import { t } from '../../i18n/index.js';
import { UserContext } from '../../providers/index.js';
import { getBusinessScopeIds, setBusinessScope } from '../../providers/urql.js';
import { Button } from '../ui/button.js';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu.js';

/** Same businesses in the same order. Order counts: the server picks the write target by it. */
function sameBusinessIds(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((id, index) => id === b[index]);
}

type BusinessOption = { id: string; name: string };

/** What the header shows for a scope: one name, the first name and how many more, or all. */
export function describeBusinessScope(scope: string[], options: BusinessOption[]): string {
  const nameOf = (id: string) => options.find(option => option.id === id)?.name ?? t('Unknown');
  if (scope.length === 0) {
    return options.length === 1 ? options[0].name : t('All businesses');
  }
  if (scope.length === 1) {
    return nameOf(scope[0]);
  }
  return `${nameOf(scope[0])} +${scope.length - 1}`;
}

/**
 * The business scope in the header: which books the screens show, and a menu to change it.
 *
 * Toggling a business only edits a pending selection, in click order, since the first business is
 * where new records are written. Applying the scope swaps the urql client and `UserProvider` reads
 * the user context again with its loader in place of the whole app, so it is applied once, when the
 * menu closes, not on each toggle.
 */
export function BusinessScopeSwitcher(): ReactElement | null {
  const { userContext } = useContext(UserContext);
  const [pending, setPending] = useState<string[]>(getBusinessScopeIds);
  const pageLoaded = useAfterPageLoad();

  // `userContext.memberships` is fetched under the active scope, so it names only the in-scope
  // businesses. The unscoped query names them all; it is skipped when there is nothing to pick.
  const contextMemberships = userContext?.context.memberships ?? [];
  const { memberships: unscopedMemberships } = useMyMemberships({
    pause: contextMemberships.length < 2 || !pageLoaded,
  });

  // Fall back while the unscoped query is in flight, or when it fails (its role gate is narrower).
  const options: BusinessOption[] = (
    unscopedMemberships.length > 0 ? unscopedMemberships : contextMemberships
  ).map(membership => ({
    id: membership.businessId,
    name: membership.businessName ?? t('Unknown'),
  }));

  if (options.length === 0) {
    return null;
  }

  const applied = getBusinessScopeIds();
  const label = describeBusinessScope(applied, options);

  if (options.length === 1) {
    return (
      <span className="truncate text-xl" dir="auto" title={label} data-slot="business-scope">
        {label}
      </span>
    );
  }

  function toggle(id: string): void {
    setPending(current =>
      current.includes(id) ? current.filter(other => other !== id) : [...current, id],
    );
  }

  function applyOnClose(open: boolean): void {
    if (open) {
      setPending(getBusinessScopeIds());
      return;
    }
    if (!sameBusinessIds(pending, getBusinessScopeIds())) {
      setBusinessScope(pending);
    }
  }

  return (
    <DropdownMenu onOpenChange={applyOnClose}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          className="h-9 min-w-0 shrink gap-1.5 px-2 text-xl font-normal"
          data-slot="business-scope"
          title={`${label}\n${t('Business scope: the books these screens show')}`}
        >
          <Building2 className="size-4 text-muted-foreground" />
          <span className="max-w-72 truncate" dir="auto">
            {label}
          </span>
          <ChevronDown className="size-4 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="center" className="w-64">
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
          {t('Business scope')}
        </DropdownMenuLabel>
        <DropdownMenuItem
          data-option="all"
          // Keep the menu open: the scope is applied when it closes.
          onSelect={event => {
            event.preventDefault();
            setPending([]);
          }}
        >
          <span className={pending.length === 0 ? 'font-medium' : undefined}>
            {t('All businesses')}
          </span>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {options.map(option => {
          const position = pending.indexOf(option.id);
          return (
            <DropdownMenuCheckboxItem
              key={option.id}
              data-option={option.id}
              checked={position >= 0}
              onSelect={event => {
                event.preventDefault();
                toggle(option.id);
              }}
            >
              <span className="flex-1 truncate">{option.name}</span>
              {position === 0 && pending.length > 1 && (
                <span className="text-xs text-muted-foreground">{t('writes here')}</span>
              )}
            </DropdownMenuCheckboxItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
