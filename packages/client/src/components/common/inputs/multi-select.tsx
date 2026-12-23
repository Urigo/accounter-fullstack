import React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { CheckIcon, ChevronDown, WandSparkles, XCircle, XIcon } from 'lucide-react';
import { t } from '../../../i18n/index.js';
import { rankOptions, useCommandListScrollReset } from '../../../lib/command-search.js';
import { cn } from '../../../lib/utils.js';
import { usePortalContainer } from '../../../providers/portal-container.js';
import { Badge } from '../../ui/badge.js';
import { Button } from '../../ui/button.js';
import {
  Command,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from '../../ui/command.js';
import { Popover, PopoverContent, PopoverTrigger } from '../../ui/popover.js';
import { Separator } from '../../ui/separator.js';
import { Tooltip, TooltipContent, TooltipTrigger } from '../../ui/tooltip.js';

/**
 * Variants for the multi-select component to handle different styles.
 * Uses class-variance-authority (cva) to define different styles based on "variant" prop.
 */
const multiSelectVariants = cva(
  'm-1 transition ease-in-out delay-150 hover:-translate-y-1 hover:scale-110 duration-300',
  {
    variants: {
      variant: {
        default: 'border-gray-950/10 text-gray-950 bg-white hover:bg-white/80',
        secondary: 'border-gray-950/10 bg-gray-100 text-gray-900 hover:bg-gray-100/80',
        destructive:
          'border-transparent bg-red-600 text-destructive-foreground hover:bg-red-600/80',
        inverted: 'inverted',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
);

/**
 * Props for MultiSelect component
 */
interface MultiSelectProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof multiSelectVariants> {
  /**
   * An array of option objects to be displayed in the multi-select component.
   * Each option object has a label, value, and an optional icon.
   */
  options: {
    /** The text to display for the option. */
    label: string;
    /** The unique value associated with the option. */
    value: string;
    /** Optional icon component to display alongside the option. */
    icon?: React.ComponentType<{ className?: string }>;
    /** Optional description to provide additional context for the option. */
    description?: string;
  }[];

  /**
   * Callback function triggered when the selected values change.
   * Receives an array of the new selected values.
   */
  onValueChange: (value: string[]) => void;

  /**
   * Callback function triggered when the options popover opens or closes.
   * Lets a caller that defers acting on the selection apply it once, when the user is done.
   * Not called if the component unmounts while the popover is open, so such a caller needs its
   * own fallback for that case, such as the close of a menu that holds it.
   */
  onOpenChange?: (open: boolean) => void;

  /** The default selected values when the component mounts. */
  defaultValue?: string[];

  /**
   * Placeholder text to be displayed when no values are selected.
   * Optional, defaults to "Select options".
   */
  placeholder?: string;

  /**
   * Animation duration in seconds for the visual effects (e.g., bouncing badges).
   * Optional, defaults to 0 (no animation).
   */
  animation?: number;

  /**
   * Maximum number of items to display. Extra selected items will be summarized.
   * Optional, defaults to 3.
   */
  maxCount?: number;

  /**
   * The modality of the popover. When set to true, interaction with outside elements
   * will be disabled and only popover content will be visible to screen readers.
   * Optional, defaults to false.
   */
  modalPopover?: boolean;

  /**
   * If true, renders the multi-select component as a child of another component.
   * Optional, defaults to false.
   */
  asChild?: boolean;

  /**
   * Additional class names to apply custom styles to the multi-select component.
   * Optional, can be used to add custom styles.
   */
  className?: string;

  /**
   * If true, renders a remove button for each selected option.
   * Optional, defaults to false.
   */
  removeButton?: boolean;
}

export const MultiSelect = React.forwardRef<HTMLButtonElement, MultiSelectProps>(
  (
    {
      options,
      onValueChange,
      onOpenChange,
      variant,
      defaultValue = [],
      placeholder = t('Select options'),
      animation = 0,
      maxCount = 3,
      modalPopover = false,
      asChild = false,
      className,
      removeButton,
      ...props
    },
    ref,
  ) => {
    // When rendered inside a modal layer (e.g. the vaul Drawer used by PopUpDrawer), the underlying
    // Radix Dialog traps focus and blocks interaction with any element portaled to `document.body`,
    // making the search input unusable and treating clicks on the popover as "outside" the drawer
    // (which closes it). Such layers provide their content element via PortalContainerContext so the
    // popover portals inside the dialog and stays focusable/clickable. Outside those layers the value
    // is `null` and the popover keeps its default `document.body` portaling.
    // See https://github.com/emilkowalski/vaul/issues/496
    const portalContainer = usePortalContainer();
    const [selectedValues, setSelectedValues] = React.useState<string[]>(defaultValue);
    const [isPopoverOpen, setIsPopoverOpen] = React.useState(false);
    // The last open state reported to `onOpenChange`. A trigger click toggles the popover twice
    // over (the button's own handler and Radix's), so reports are deduplicated against this.
    const reportedOpenRef = React.useRef(false);
    const setPopoverOpen = (open: boolean) => {
      setIsPopoverOpen(open);
      if (reportedOpenRef.current !== open) {
        reportedOpenRef.current = open;
        onOpenChange?.(open);
      }
    };
    const [isAnimating, setIsAnimating] = React.useState(false);
    // The search lives here, outside the popover content, so it is cleared whenever the popover
    // opens or closes (adjusting state during render, as React recommends over an effect) — the
    // same fresh start the uncontrolled input used to get from remounting.
    const [search, setSearch] = React.useState('');
    const [searchOpenState, setSearchOpenState] = React.useState(isPopoverOpen);
    if (searchOpenState !== isPopoverOpen) {
      setSearchOpenState(isPopoverOpen);
      setSearch('');
    }
    const listRef = useCommandListScrollReset(search);
    // Snapshot of the selection taken when the popover opens, used to order the
    // option list (selected first) without reshuffling while the user toggles items.
    const [orderSnapshot, setOrderSnapshot] = React.useState<string[]>(defaultValue);

    const orderedOptions = React.useMemo(() => {
      const selected = new Set(orderSnapshot);
      return [
        ...options.filter(option => selected.has(option.value)),
        ...options.filter(option => !selected.has(option.value)),
      ];
    }, [options, orderSnapshot]);

    const rankedOptions = React.useMemo(
      () => rankOptions(orderedOptions, search, option => [option.label, option.description]),
      [orderedOptions, search],
    );
    const isSearching = search.trim() !== '';

    const handleInputKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
      if (event.key === 'Enter') {
        setPopoverOpen(true);
      } else if (event.key === 'Backspace' && !event.currentTarget.value) {
        const newSelectedValues = [...selectedValues];
        newSelectedValues.pop();
        setSelectedValues(newSelectedValues);
        onValueChange(newSelectedValues);
      }
    };

    const toggleOption = (option: string) => {
      const newSelectedValues = selectedValues.includes(option)
        ? selectedValues.filter(value => value !== option)
        : [...selectedValues, option];
      setSelectedValues(newSelectedValues);
      onValueChange(newSelectedValues);
    };

    const handleClear = () => {
      setSelectedValues([]);
      onValueChange([]);
    };

    const handleTogglePopover = () => {
      setPopoverOpen(!isPopoverOpen);
    };

    const clearExtraOptions = () => {
      const newSelectedValues = selectedValues.slice(0, maxCount);
      setSelectedValues(newSelectedValues);
      onValueChange(newSelectedValues);
    };

    const toggleAll = () => {
      if (selectedValues.length === options.length) {
        handleClear();
      } else {
        const allValues = options.map(option => option.value);
        setSelectedValues(allValues);
        onValueChange(allValues);
      }
    };

    return (
      <Popover
        open={isPopoverOpen}
        onOpenChange={open => {
          if (open) {
            setOrderSnapshot(selectedValues);
          }
          setPopoverOpen(open);
        }}
        modal={modalPopover || !!portalContainer}
      >
        <PopoverTrigger asChild={asChild}>
          <Button
            ref={ref}
            variant="outline"
            {...props}
            onClick={handleTogglePopover}
            className={cn(
              'flex w-full p-1 rounded-md border border-input shadow-xs min-h-9 h-auto items-center justify-between bg-inherit hover:bg-inherit [&_svg]:pointer-events-auto',
              className,
            )}
          >
            {selectedValues.length > 0 ? (
              <div className="flex justify-between items-center w-full">
                <div className="flex flex-wrap items-center">
                  {selectedValues.slice(0, maxCount).map(value => {
                    const option = options.find(o => o.value === value);
                    const IconComponent = option?.icon;
                    return (
                      <Badge
                        key={value}
                        className={cn(
                          isAnimating ? 'animate-bounce' : '',
                          multiSelectVariants({ variant }),
                        )}
                        style={{ animationDuration: `${animation}s` }}
                      >
                        {IconComponent && <IconComponent className="h-4 w-4 me-2" />}
                        {option?.label}
                        {removeButton && (
                          <Button
                            className="h-4 w-4  p-0"
                            variant="link"
                            onClick={event => {
                              event.stopPropagation();
                              toggleOption(value);
                            }}
                          >
                            <XCircle className="h-4 w-4 cursor-pointer" />
                          </Button>
                        )}
                      </Badge>
                    );
                  })}
                  {selectedValues.length > maxCount && (
                    <Badge
                      className={cn(
                        'bg-transparent text-gray-950 border-gray-950/1 hover:bg-transparent p-0 gap-0',
                        isAnimating ? 'animate-bounce' : '',
                        multiSelectVariants({ variant }),
                      )}
                      style={{ animationDuration: `${animation}s` }}
                    >
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <span
                            role="button"
                            tabIndex={0}
                            className="ps-2 pe-1 py-0.5 cursor-help outline-none focus-visible:underline"
                          >
                            {t('+ {count} more', { count: selectedValues.length - maxCount })}
                          </span>
                        </TooltipTrigger>
                        <TooltipContent
                          className="flex flex-col gap-0.5"
                          container={portalContainer}
                        >
                          {selectedValues.slice(maxCount).map(value => {
                            const option = options.find(o => o.value === value);
                            return <span key={value}>{option?.label ?? value}</span>;
                          })}
                        </TooltipContent>
                      </Tooltip>
                      {removeButton && (
                        <Button
                          className="h-4 w-4 p-0 me-1"
                          variant="link"
                          onClick={event => {
                            event.stopPropagation();
                            clearExtraOptions();
                          }}
                        >
                          <XCircle className="h-4 w-4 cursor-pointer" />
                        </Button>
                      )}
                    </Badge>
                  )}
                </div>
                <div className="flex items-center justify-between">
                  <XIcon
                    className="h-4 mx-2 cursor-pointer text-gray-500"
                    onClick={event => {
                      event.stopPropagation();
                      handleClear();
                    }}
                  />
                  <Separator orientation="vertical" className="flex min-h-6 h-full" />
                  <ChevronDown className="h-4 mx-2 cursor-pointer text-gray-500" />
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between w-full mx-auto">
                <span className="text-sm text-gray-500 mx-3">{placeholder}</span>
                <ChevronDown className="h-4 cursor-pointer text-gray-500 mx-2" />
              </div>
            )}
          </Button>
        </PopoverTrigger>
        <PopoverContent
          className="w-auto p-0"
          align="start"
          container={portalContainer}
          onEscapeKeyDown={() => setPopoverOpen(false)}
        >
          {/* Filtering and ordering happen in `rankOptions`; see there for why cmdk's own
              filter isn't used. */}
          <Command shouldFilter={false}>
            <CommandInput
              placeholder={t('Search...')}
              onKeyDown={handleInputKeyDown}
              value={search}
              onValueChange={setSearch}
            />
            <CommandList ref={listRef}>
              {/* Not `CommandEmpty`: the Close item below is always mounted, so cmdk's count of
                  items never reaches zero. */}
              {isSearching && rankedOptions.length === 0 && (
                <div className="py-6 text-center text-sm">{t('No results found.')}</div>
              )}
              <CommandGroup>
                {/* "Select All" selects every option, not just the matches, so it is hidden
                    while a search narrows the list. */}
                {!isSearching && (
                  <CommandItem key="all" onSelect={toggleAll} className="cursor-pointer">
                    <div
                      className={cn(
                        'me-2 flex h-4 w-4 items-center justify-center rounded-sm border border-gray-900',
                        selectedValues.length === options.length
                          ? 'bg-gray-900 text-gray-50'
                          : 'opacity-50 [&_svg]:invisible',
                      )}
                    >
                      <CheckIcon className="h-4 w-4" />
                    </div>
                    <span>{t('(Select All)')}</span>
                  </CommandItem>
                )}
                {rankedOptions.map(option => {
                  const isSelected = selectedValues.includes(option.value);
                  return (
                    <CommandItem
                      key={option.value}
                      value={option.value}
                      onSelect={() => toggleOption(option.value)}
                      className="cursor-pointer"
                    >
                      <div
                        className={cn(
                          'me-2 flex h-4 w-4 items-center justify-center rounded-sm border border-gray-900',
                          isSelected ? 'bg-gray-900 text-gray-50' : 'opacity-50 [&_svg]:invisible',
                        )}
                      >
                        <CheckIcon className="h-4 w-4" />
                      </div>
                      {option.icon && <option.icon className="me-2 h-4 w-4 text-gray-500" />}
                      <span>{option.label}</span>
                      {option.description && (
                        <span className="text-xs opacity-65">{option.description}</span>
                      )}
                    </CommandItem>
                  );
                })}
              </CommandGroup>
              <CommandSeparator />
              <CommandGroup>
                <div className="flex items-center justify-between">
                  {selectedValues.length > 0 && (
                    <>
                      <CommandItem
                        onSelect={handleClear}
                        className="flex-1 justify-center cursor-pointer"
                      >
                        {t('Clear')}
                      </CommandItem>
                      <Separator orientation="vertical" className="flex min-h-6 h-full" />
                    </>
                  )}
                  <CommandItem
                    onSelect={() => setPopoverOpen(false)}
                    className="flex-1 justify-center cursor-pointer max-w-full"
                  >
                    {t('Close')}
                  </CommandItem>
                </div>
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
        {animation > 0 && selectedValues.length > 0 && (
          <WandSparkles
            className={cn(
              'cursor-pointer my-2 text-gray-950 bg-white w-5 h-5',
              isAnimating ? '' : 'text-gray-500',
            )}
            onClick={() => setIsAnimating(!isAnimating)}
          />
        )}
      </Popover>
    );
  },
);

MultiSelect.displayName = 'MultiSelect';
