import { useMemo, useState, type ReactElement } from 'react';
import { Building2, FileSearch, Receipt } from 'lucide-react';
import { useNavigate } from 'react-router';
import { useGetBusinesses } from '../../hooks/use-get-businesses.js';
import { useWorkspaceFeatures } from '../../hooks/use-workspace-features.js';
import { t } from '../../i18n/index.js';
import { ROUTES } from '../../router/routes.js';
import {
  CommandDialog,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '../ui/command.js';
import { sidelinks, sidelinksWith, type SideLink } from './sidelinks.js';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type PageEntry = {
  key: string;
  title: string;
  group: string | null;
  href: string;
  icon: ReactElement;
};

/** Every sidebar entry that navigates, with the title of its group. */
export function navigablePages(links: SideLink[] = sidelinks): PageEntry[] {
  return links.flatMap(link => {
    const entries: PageEntry[] = [];
    if (link.href) {
      entries.push({
        key: link.href,
        title: link.title,
        group: null,
        href: link.href,
        icon: link.icon,
      });
    }
    for (const sub of link.sub ?? []) {
      if (sub.href) {
        entries.push({
          key: sub.href,
          title: sub.title,
          group: link.title,
          href: sub.href,
          icon: sub.icon,
        });
      }
    }
    return entries;
  });
}

/**
 * The search palette: jump to a page or a business, search charges by text, or open a charge by
 * its id. Loaded when first opened, so cmdk and the businesses query stay out of the first bundle.
 */
export function CommandPaletteDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}): ReactElement {
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const { businesses } = useGetBusinesses();
  const { features } = useWorkspaceFeatures();
  const pages = useMemo(() => navigablePages(sidelinksWith(features)), [features]);
  const text = search.trim();

  function go(href: string): void {
    onOpenChange(false);
    setSearch('');
    navigate(href);
  }

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('Search')}
      description={t('Find a page, a business or a charge')}
    >
      <CommandInput
        placeholder={t('Search pages, businesses, or charges…')}
        value={search}
        onValueChange={setSearch}
      />
      <CommandList>
        {text && (
          // Always shown for any text: cmdk would hide a group none of whose items match it.
          <CommandGroup heading={t('Charges')} forceMount>
            {UUID_PATTERN.test(text) && (
              <CommandItem
                forceMount
                value={`open-charge ${text}`}
                onSelect={() => go(ROUTES.CHARGES.DETAIL(text))}
              >
                <Receipt />
                {t('Open charge {text}', { text })}
              </CommandItem>
            )}
            <CommandItem
              forceMount
              value={`search-charges ${text}`}
              onSelect={() => go(ROUTES.CHARGES.ALL({ freeText: text }))}
            >
              <FileSearch />
              {t('Search charges for “{text}”', { text })}
            </CommandItem>
          </CommandGroup>
        )}
        <CommandGroup heading={t('Pages')}>
          {pages.map(page => (
            <CommandItem
              key={page.key}
              value={`${page.group ?? ''} ${page.title}`}
              onSelect={() => go(page.href)}
            >
              {page.icon}
              <span>{page.title}</span>
              {page.group && <span className="ms-auto text-xs text-gray-500">{page.group}</span>}
            </CommandItem>
          ))}
        </CommandGroup>
        {businesses.length > 0 && (
          <CommandGroup heading={t('Businesses')}>
            {businesses.map(business => (
              <CommandItem
                key={business.id}
                value={`business ${business.name} ${business.id}`}
                onSelect={() => go(ROUTES.BUSINESSES.DETAIL(business.id))}
              >
                <Building2 />
                <span>{business.name}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
      </CommandList>
    </CommandDialog>
  );
}
