import { useEffect, useState, type ComponentProps, type ReactElement } from 'react';
import { Input } from './accounter.js';

/**
 * A text setting without a button of its own: it is handed over when the user leaves it or presses
 * Enter. A required one that was emptied goes back to what was saved.
 */
export function SavedInput({
  saved,
  onCommit,
  ...props
}: {
  saved: string;
  onCommit: (value: string) => void;
} & Omit<
  ComponentProps<typeof Input>,
  'value' | 'defaultValue' | 'onChange' | 'onBlur'
>): ReactElement {
  const [value, setValue] = useState(saved);
  useEffect(() => setValue(saved), [saved]);

  return (
    <Input
      {...props}
      value={value}
      onChange={event => setValue(event.target.value)}
      onBlur={() => {
        const typed = value.trim();
        if (props.required && !typed) setValue(saved);
        else onCommit(typed);
      }}
      onKeyDown={event => {
        if (event.key === 'Enter') event.currentTarget.blur();
      }}
    />
  );
}
