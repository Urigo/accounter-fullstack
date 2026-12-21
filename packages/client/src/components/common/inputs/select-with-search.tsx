import { useMemo, useState } from 'react';
import { CheckIcon, ChevronDownIcon } from 'lucide-react';
import { rankOptions, useCommandListScrollReset } from '../../../lib/command-search.js';
import { cn } from '../../../lib/utils.js';
import { Button } from '../../ui/button.js';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '../../ui/command.js';
import { Popover, PopoverContent, PopoverTrigger } from '../../ui/popover.js';

function SelectWithSearch({
  options,
  value,
  onChange,
  search,
  onSearchChange,
  placeholder,
  empty,
}: {
  options: Array<{ value: string; label: string }>;
  value: string | null;
  onChange: (value: string | null) => void;
  search: string | null;
  onSearchChange: (value: string | null) => void;
  placeholder?: string;
  empty: React.ReactNode;
}) {
  const [open, setOpen] = useState<boolean>(false);
  const searchText = search ?? '';
  const listRef = useCommandListScrollReset(searchText);
  const rankedOptions = useMemo(
    () => rankOptions(options, searchText, option => [option.label]),
    [options, searchText],
  );

  return (
    <div className="space-y-2 w-[300px]">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            variant="outline"
            // Radix's PopoverTrigger adds aria-controls (the popover's id) at runtime.
            // oxlint-disable-next-line jsx-a11y/role-has-required-aria-props
            role="combobox"
            aria-expanded={open}
            className="w-full justify-between bg-white px-3 font-normal outline-offset-0 hover:bg-white focus-visible:border-gray-950 focus-visible:outline-[3px] focus-visible:outline-ring/20 dark:bg-gray-950 dark:hover:bg-gray-950 dark:focus-visible:border-gray-300"
          >
            <span className={cn('truncate', !value && 'text-gray-500 dark:text-gray-400')}>
              {value ? options.find(option => option.value === value)?.label : 'Select'}
            </span>
            <ChevronDownIcon
              strokeWidth={2}
              className="shrink-0 text-gray-500/80 dark:text-gray-400/80 size-4"
              aria-hidden="true"
            />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          className="w-full min-w-[var(--radix-popper-anchor-width)] border-gray-200 p-0 dark:border-gray-800"
          align="start"
        >
          {/* Filtering and ordering happen in `rankOptions`; see there for why cmdk's own filter isn't used. */}
          <Command shouldFilter={false}>
            <CommandInput
              placeholder={placeholder || 'Search...'}
              onValueChange={onSearchChange}
              value={searchText}
            />
            <CommandList ref={listRef}>
              <CommandEmpty>{empty}</CommandEmpty>
              <CommandGroup>
                {rankedOptions.map(option => (
                  <CommandItem
                    key={option.value}
                    value={option.value}
                    onSelect={currentValue => {
                      onChange(currentValue === value ? null : currentValue);
                      setOpen(false);
                    }}
                  >
                    <span>{option.label}</span>
                    {value === option.value && (
                      <CheckIcon strokeWidth={2} className="ml-auto size-4" />
                    )}
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </div>
  );
}

export { SelectWithSearch };
