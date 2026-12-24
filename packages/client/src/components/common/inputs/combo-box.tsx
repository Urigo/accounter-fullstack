import React, { useMemo, type ComponentProps, type Ref } from 'react';
import { Check, ChevronDownIcon, PlusIcon, XIcon } from 'lucide-react';
import { useMediaQuery } from '../../../hooks/use-media-query.js';
import { t } from '../../../i18n/index.js';
import { rankOptions, useCommandListScrollReset } from '../../../lib/command-search.js';
import { cn } from '../../../lib/utils.js';
import { usePortalContainer } from '../../../providers/portal-container.js';
import { Button } from '../../ui/button.js';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '../../ui/command.js';
import { Drawer, DrawerContent, DrawerTrigger } from '../../ui/drawer.js';
import { FormControl } from '../../ui/form.js';
import { Label } from '../../ui/label.js';
import { Popover, PopoverContent, PopoverTrigger } from '../../ui/popover.js';

type Option = {
  value: string;
  label: string;
  description?: string;
};

export type ComboBoxProps = {
  data: Array<Option>;
  placeholder?: string;
  triggerProps?: Omit<React.ComponentProps<typeof Button>, 'disabled'>;
  disabled?: boolean;
  onChange?: ((option: string | null) => void) | undefined;
  value?: string | null;
  formPart?: boolean;
  error?: string;
  /** Rendered above the trigger. Carried over from Mantine's `Select`. */
  label?: string;
  id?: string;
  /** Associates the trigger with a form element rendered outside it. */
  form?: string;
  required?: boolean;
  /**
   * Both exist for react-hook-form. Every call site spreads a `field` object in, so until
   * these were declared the `ref` and `onBlur` inside it were dropped: the field never
   * registered as touched, `onBlur`-mode validation never ran, and `shouldFocusError` had
   * no node to focus after a failed submit.
   */
  onBlur?: () => void;
  ref?: Ref<HTMLButtonElement>;
  /**
   * Offers a "clear" item at the top of the list while a value is selected, which calls
   * `onChange(null)`. Use it for nullable fields.
   */
  clearable?: boolean;
  /** Text of the clear item. */
  clearLabel?: string;
  /**
   * Offers a "create" item at the bottom of the list while the search text matches no option's
   * label exactly. Selecting it closes the list and calls `onCreate` with the trimmed search text,
   * so the caller can open a creation dialog pre-filled with it (the list is gone by then, so the
   * dialog must not live inside it).
   */
  onCreate?: (search: string) => void;
  /** Text of the create item. Defaults to `Create "<search>"`. */
  createLabel?: (search: string) => string;
};

export function ComboBox({
  data,
  placeholder,
  triggerProps,
  disabled,
  onChange,
  value,
  formPart,
  error,
  label,
  id,
  form,
  required,
  onBlur,
  ref,
  clearable,
  clearLabel,
  onCreate,
  createLabel,
}: ComboBoxProps) {
  const generatedId = React.useId();
  const triggerId = id ?? generatedId;
  const errorId = `${triggerId}-error`;
  // Inside `formPart` the surrounding FormControl already points the trigger at its
  // FormMessage, so `error` is not passed there and this wiring is for standalone use.
  const errorProps = error ? { 'aria-invalid': true, 'aria-describedby': errorId } : {};
  const [open, setOpen] = React.useState(false);
  // When the ComboBox is rendered inside a modal layer (e.g. the vaul Drawer used by PopUpDrawer),
  // the underlying Radix Dialog traps focus and blocks interaction with any element portaled to
  // `document.body`, making the search input unusable. Such layers provide their content element via
  // PortalContainerContext so the popover portals inside the dialog and stays focusable/clickable.
  // Outside those layers the value is `null` and the popover keeps its default `document.body`
  // portaling, avoiding clipping in scrollable/overflow containers. Radix Popper positions with
  // `strategy: "fixed"`, so the container choice does not affect placement.
  // See https://github.com/emilkowalski/vaul/issues/496
  const portalContainer = usePortalContainer();
  const isDesktop = useMediaQuery('(min-width: 768px)');

  const selectedOption = useMemo(() => {
    if (!value) return null;
    return data.find(option => option.value === value) || null;
  }, [value, data]);

  if (isDesktop) {
    return (
      <div className="flex flex-col gap-1 w-full">
        {label ? <Label htmlFor={triggerId}>{label}</Label> : null}
        <Popover modal open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild className="w-full min-w-40">
            <Trigger
              id={triggerId}
              ref={ref}
              onBlur={onBlur}
              placeholder={placeholder}
              form={form}
              aria-required={required || undefined}
              {...errorProps}
              selectedOption={selectedOption}
              disabled={disabled}
              formPart={formPart}
              {...triggerProps}
            />
          </PopoverTrigger>
          <PopoverContent className="w-full p-0" align="start" container={portalContainer}>
            <OptionsList
              setOpen={setOpen}
              onChange={onChange}
              data={data}
              placeholder={placeholder}
              value={value}
              clearLabel={clearable ? (clearLabel ?? t('Clear selection')) : undefined}
              onCreate={onCreate}
              createLabel={createLabel}
            />
          </PopoverContent>
        </Popover>
        {error && (
          <p id={errorId} className="text-xs text-red-500">
            {error}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1 w-full">
      {label ? <Label htmlFor={triggerId}>{label}</Label> : null}
      <Drawer open={open} onOpenChange={setOpen}>
        <DrawerTrigger asChild>
          <Trigger
            id={triggerId}
            ref={ref}
            onBlur={onBlur}
            placeholder={placeholder}
            form={form}
            aria-required={required || undefined}
            {...errorProps}
            selectedOption={selectedOption}
            disabled={disabled}
            formPart={formPart}
            {...triggerProps}
          />
        </DrawerTrigger>
        <DrawerContent>
          <div className="mt-4 border-t">
            <OptionsList
              setOpen={setOpen}
              onChange={onChange}
              data={data}
              placeholder={placeholder}
              value={value}
              clearLabel={clearable ? (clearLabel ?? t('Clear selection')) : undefined}
              onCreate={onCreate}
              createLabel={createLabel}
            />
          </div>
        </DrawerContent>
      </Drawer>
      {error && (
        <p id={errorId} className="text-xs text-red-500">
          {error}
        </p>
      )}
    </div>
  );
}

type TriggerProps = ComponentProps<typeof Button> & {
  formPart?: boolean;
  placeholder?: string;
  selectedOption: Option | null;
};

function Trigger({
  formPart,
  placeholder,
  selectedOption,
  className,
  ...triggerProps
}: TriggerProps) {
  // `className` is pulled out and merged rather than left in `triggerProps`: PopoverTrigger and
  // DrawerTrigger both pass one down through `asChild`, and spreading it last silently replaced
  // the trigger's own layout classes — which is why `justify-start` never took effect and the
  // Button fell back to its base `justify-center`.
  const button = (
    <Button
      variant="outline"
      className={cn('w-full justify-between border-input font-normal', className)}
      {...triggerProps}
    >
      {/* The label takes the free space and truncates, so a long option cannot push the
          chevron off the right edge. */}
      <span className={cn('truncate text-start', !selectedOption && 'text-muted-foreground')}>
        {selectedOption ? selectedOption.label : placeholder}
      </span>
      <ChevronDownIcon
        strokeWidth={2}
        className="shrink-0 text-gray-500/80 size-4"
        aria-hidden="true"
      />
    </Button>
  );

  return formPart ? <FormControl>{button}</FormControl> : button;
}

function OptionsList({
  setOpen,
  onChange,
  placeholder,
  data,
  value,
  clearLabel,
  onCreate,
  createLabel,
}: {
  setOpen: (open: boolean) => void;
  onChange?: (option: string | null) => void;
  placeholder?: string;
  data: Array<Option>;
  value?: string | null;
  /** Set only when the combo box is clearable. */
  clearLabel?: string;
  onCreate?: (search: string) => void;
  createLabel?: (search: string) => string;
}) {
  // The popover/drawer content unmounts on close, so the search starts empty on every open.
  const [search, setSearch] = React.useState('');
  const listRef = useCommandListScrollReset(search);
  const rankedOptions = useMemo(
    () => rankOptions(data, search, option => [option.label, option.description]),
    [data, search],
  );
  const createSearch = search.trim();
  const showCreate =
    !!onCreate &&
    !!createSearch &&
    !data.some(option => option.label.trim().toLowerCase() === createSearch.toLowerCase());

  return (
    // Filtering and ordering happen in `rankOptions`; see there for why cmdk's own filter isn't used.
    <Command shouldFilter={false}>
      <CommandInput
        placeholder={placeholder ?? t('Filter options...')}
        value={search}
        onValueChange={setSearch}
      />
      <CommandList ref={listRef}>
        <CommandEmpty>{t('No results found.')}</CommandEmpty>
        {/* Only offered before searching, so it never sits among (or stands in for) results. */}
        {clearLabel && value && !search ? (
          <CommandGroup>
            <CommandItem
              // Kept apart from option values, which cmdk also uses as item ids.
              value="__combo-box-clear__"
              data-combo-box-clear=""
              onSelect={() => {
                onChange?.(null);
                setOpen(false);
              }}
            >
              <XIcon className="opacity-65" aria-hidden="true" />
              <span className="text-muted-foreground">{clearLabel}</span>
            </CommandItem>
          </CommandGroup>
        ) : null}
        <CommandGroup>
          {rankedOptions.map(option => (
            <CommandItem
              key={option.value}
              value={option.value}
              onSelect={() => {
                onChange?.(option.value);
                setOpen(false);
              }}
            >
              <div className="flex flex-col">
                <span>{option.label}</span>
                {option.description && (
                  <span className="text-xs opacity-65">{option.description}</span>
                )}
              </div>
              <Check
                className={cn('ms-auto', option.value === value ? 'opacity-100' : 'opacity-0')}
              />
            </CommandItem>
          ))}
        </CommandGroup>
        {/* Rendered last, after the matches, so a partial match stays the first (and default) item. */}
        {showCreate ? (
          <CommandGroup>
            <CommandItem
              // Kept apart from option values, which cmdk also uses as item ids.
              value="__combo-box-create__"
              data-combo-box-create=""
              onSelect={() => {
                setOpen(false);
                onCreate?.(createSearch);
              }}
            >
              <PlusIcon className="opacity-65" aria-hidden="true" />
              <span>
                {createLabel
                  ? createLabel(createSearch)
                  : t('Create "{search}"', { search: createSearch })}
              </span>
            </CommandItem>
          </CommandGroup>
        ) : null}
      </CommandList>
    </Command>
  );
}
