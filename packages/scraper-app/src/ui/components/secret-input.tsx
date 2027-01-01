import { useState, type ComponentProps, type ReactElement } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from './accounter.js';

/** A password or a key, hidden until the user asks to see it. */
export function SecretInput({
  secret = 'password',
  ...props
}: Omit<ComponentProps<typeof InputGroupInput>, 'type'> & {
  /** What the button says it shows. */
  secret?: string;
}): ReactElement {
  const [shown, setShown] = useState(false);
  return (
    <InputGroup className="bg-hc-surface">
      <InputGroupInput {...props} type={shown ? 'text' : 'password'} />
      <InputGroupAddon align="inline-end">
        <InputGroupButton
          size="icon-xs"
          aria-label={`${shown ? 'Hide' : 'Show'} ${secret}`}
          onClick={() => setShown(s => !s)}
        >
          {shown ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
        </InputGroupButton>
      </InputGroupAddon>
    </InputGroup>
  );
}
