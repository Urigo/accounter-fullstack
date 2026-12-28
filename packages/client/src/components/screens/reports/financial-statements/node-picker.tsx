import { useMemo, useState, type ReactElement } from 'react';
import { CheckIcon, ChevronDownIcon, XIcon } from 'lucide-react';
import { t } from '../../../../i18n/index.js';
import { rankOptions, useCommandListScrollReset } from '../../../../lib/command-search.js';
import { cn } from '../../../../lib/utils.js';
import { Badge } from '../../../ui/badge.js';
import { Button } from '../../../ui/button.js';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '../../../ui/command.js';
import { Popover, PopoverContent, PopoverTrigger } from '../../../ui/popover.js';
import type { NodeOption } from './settings-draft.js';

/** How many options the open list renders; a search narrows a longer template down. */
const SHOWN_OPTIONS = 150;

type Props = {
  /** The nodes of the statement's template; null when the statement has no template to pick from */
  options: readonly NodeOption[] | null;
  /** The linked node IDs */
  value: readonly string[];
  onChange: (nodeIds: string[]) => void;
  /** Names the picker for assistive technology and for tests: the row it links */
  label: string;
  testId?: string;
};

/**
 * What tells one option from another of the same path: the name the dynamic report shows it under,
 * when that is not the label, and how many accounts a heading has under it.
 */
function OptionFacts({ option }: { option: NodeOption }): ReactElement | null {
  const { name, accountCount, isEmpty } = option;
  if (name === undefined && accountCount === null) {
    return null;
  }
  return (
    <span className="flex flex-wrap gap-x-2 text-xs text-gray-500" data-option-facts>
      {name !== undefined && (
        <span>
          {t('In the dynamic report:')} <bdi dir="auto">{name}</bdi>
        </span>
      )}
      {accountCount !== null && (
        <span className={cn(isEmpty && 'text-amber-700')} data-account-count={accountCount}>
          {isEmpty
            ? t('No accounts under it')
            : accountCount === 0
              ? t('Accounts by the side of their balance')
              : accountCount === 1
                ? t('1 account')
                : t('{count} accounts', { count: accountCount })}
        </span>
      )}
    </span>
  );
}

/**
 * The template headings and accounts a row adds up, each shown by its path in the template. A
 * linked ID the template no longer has is shown as missing, and can only be removed.
 */
export function NodePicker({ options, value, onChange, label, testId }: Props): ReactElement {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const listRef = useCommandListScrollReset(search);
  const byId = useMemo(
    () => new Map((options ?? []).map(option => [option.id, option])),
    [options],
  );
  const selected = useMemo(() => new Set(value), [value]);
  // Empty headings come last, so that of two headings of one name the one with accounts is first.
  const ranked = useMemo(() => {
    const found = rankOptions(options ?? [], search, option => [option.path, option.name ?? '']);
    return [...found.filter(option => !option.isEmpty), ...found.filter(option => option.isEmpty)];
  }, [options, search]);

  const toggle = (nodeId: string) =>
    onChange(selected.has(nodeId) ? value.filter(id => id !== nodeId) : [...value, nodeId]);

  return (
    <div className="flex flex-col gap-1.5" data-testid={testId}>
      {value.length > 0 && (
        <ul className="flex flex-wrap gap-1" aria-label={t('Linked template rows')}>
          {value.map(nodeId => {
            const option = byId.get(nodeId);
            // With no template to compare with, a link cannot be called missing.
            const missing = options !== null && !option;
            // A heading with no accounts under it adds nothing to the row.
            const empty = option?.isEmpty === true;
            return (
              <li key={nodeId}>
                <Badge
                  variant={missing ? 'destructive' : empty ? 'outline' : 'secondary'}
                  className={cn('gap-1 font-normal', empty && 'border-amber-400 text-amber-800')}
                  data-missing={missing || undefined}
                  data-empty={empty || undefined}
                >
                  <bdi dir="auto">
                    {option?.path ??
                      (missing ? t('Not in the template: {id}', { id: nodeId }) : nodeId)}
                  </bdi>
                  {empty && (
                    <span>
                      {option.name === undefined ? (
                        t('(no accounts under it)')
                      ) : (
                        <>
                          {t('(no accounts under it; in the dynamic report:')}{' '}
                          <bdi dir="auto">{option.name}</bdi>)
                        </>
                      )}
                    </span>
                  )}
                  <button
                    type="button"
                    className="rounded-sm opacity-70 hover:opacity-100"
                    aria-label={t('Remove the link to {name}', { name: option?.path ?? nodeId })}
                    onClick={() => toggle(nodeId)}
                  >
                    <XIcon className="size-3" aria-hidden="true" />
                  </button>
                </Badge>
              </li>
            );
          })}
        </ul>
      )}
      <Popover
        open={open}
        onOpenChange={next => {
          setOpen(next);
          setSearch('');
        }}
      >
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={options === null}
            aria-label={t('Link template rows to {name}', { name: label })}
            className="w-fit gap-1.5 font-normal"
          >
            {value.length === 0 ? t('Link template rows') : t('Change links')}
            <ChevronDownIcon className="size-4 opacity-60" aria-hidden="true" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-96 p-0" align="start">
          <Command shouldFilter={false}>
            <CommandInput
              value={search}
              onValueChange={setSearch}
              placeholder={t('Search headings and accounts')}
            />
            <CommandList ref={listRef}>
              <CommandEmpty>{t('No matching template rows')}</CommandEmpty>
              <CommandGroup>
                {ranked.slice(0, SHOWN_OPTIONS).map(option => (
                  <CommandItem
                    key={option.id}
                    value={option.id}
                    onSelect={() => toggle(option.id)}
                    data-node-id={option.id}
                  >
                    <CheckIcon
                      className={cn(
                        'size-4',
                        selected.has(option.id) ? 'opacity-100' : 'opacity-0',
                      )}
                      aria-hidden="true"
                    />
                    <span className="flex min-w-0 flex-col">
                      <bdi dir="auto" className={cn(option.isHeading && 'font-medium')}>
                        {option.path}
                      </bdi>
                      <OptionFacts option={option} />
                    </span>
                  </CommandItem>
                ))}
              </CommandGroup>
              {ranked.length > SHOWN_OPTIONS && (
                <p className="px-3 py-2 text-xs text-gray-500">
                  {t('Showing the first {shown} of {total}: search to narrow the list.', {
                    shown: SHOWN_OPTIONS,
                    total: ranked.length,
                  })}
                </p>
              )}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </div>
  );
}
