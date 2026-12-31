import { useId, useState, type FormEvent, type ReactElement } from 'react';
import {
  NICKNAME,
  POALIM_OPTIONS,
  SOURCE_FIELDS,
  SOURCE_NOTES,
  type PoalimOption,
  type SourceField,
} from '../lib/source-fields.js';
import type { ConfigurableSourceType, SourceConfig } from '../lib/source-types.js';
import {
  Button,
  Checkbox,
  DialogFooter,
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  Input,
} from './accounter.js';
import { Banner } from './honeycomb.js';
import { SecretInput } from './secret-input.js';

/** A source's stored text fields by name, whatever its type. */
function storedText(source: SourceConfig | undefined, name: string): string {
  const value = (source as Record<string, unknown> | undefined)?.[name];
  return typeof value === 'string' ? value : '';
}

function TextField({
  id,
  field,
  value,
  onChange,
}: {
  id: string;
  field: SourceField;
  value: string;
  onChange: (value: string) => void;
}): ReactElement {
  const problem = field.problem?.(value) ?? null;
  const help = problem ?? field.description;
  const props = {
    id,
    name: field.name,
    value,
    required: !field.optional,
    autoComplete: 'off',
    'aria-invalid': problem ? true : undefined,
    'aria-describedby': help ? `${id}-help` : undefined,
    onChange: (event: { target: { value: string } }) => onChange(event.target.value),
  };
  return (
    <Field data-invalid={problem ? true : undefined} className="gap-2">
      <FieldLabel htmlFor={id}>
        {field.label}
        {field.optional && <span className="font-normal text-hc-fg-3">optional</span>}
      </FieldLabel>
      {field.secret ? <SecretInput {...props} /> : <Input {...props} className="bg-hc-surface" />}
      {problem ? (
        <FieldError id={`${id}-help`}>{problem}</FieldError>
      ) : (
        field.description && (
          <FieldDescription id={`${id}-help`}>{field.description}</FieldDescription>
        )
      )}
    </Field>
  );
}

/** The login of one bank or card company: the same form for all, with what each asks for. */
export function SourceForm({
  type,
  source,
  saving,
  error,
  onSave,
  onCancel,
}: {
  type: ConfigurableSourceType;
  /** The source to edit. A new one has none. */
  source?: SourceConfig;
  saving: boolean;
  error: string | null;
  onSave: (data: Record<string, unknown>) => void;
  onCancel: () => void;
}): ReactElement {
  const formId = useId();
  const fields = [NICKNAME, ...SOURCE_FIELDS[type]];
  const [values, setValues] = useState(
    () => new Map(fields.map(({ name }) => [name, storedText(source, name)])),
  );
  const [options, setOptions] = useState(() => (source?.type === 'poalim' ? source.options : {}));

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const data: Record<string, unknown> = {};
    for (const { name, secret, optional, problem } of fields) {
      const typed = values.get(name) ?? '';
      if (problem?.(typed)) return;
      const value = secret ? typed : typed.trim();
      // An emptied field is sent as such, to clear what was there; one that was never filled in is
      // left out, so that it is no change to the vault.
      if (!optional || value || storedText(source, name)) data[name] = value;
    }
    if (type === 'poalim') {
      const chosen = POALIM_OPTIONS.map(({ name }) => [name, options?.[name] ?? false]);
      data.options = { ...options, ...Object.fromEntries(chosen) };
    }
    onSave(data);
  }

  const setOption = (name: PoalimOption, on: boolean) =>
    setOptions(previous => ({ ...previous, [name]: on }));

  return (
    <form className="grid gap-5" onSubmit={handleSubmit}>
      {SOURCE_NOTES[type] && <Banner tone="info">{SOURCE_NOTES[type]}</Banner>}
      {fields.map(field => (
        <TextField
          key={field.name}
          id={`${formId}-${field.name}`}
          field={field}
          value={values.get(field.name) ?? ''}
          onChange={value => setValues(previous => new Map(previous).set(field.name, value))}
        />
      ))}
      {type === 'poalim' && (
        <div className="grid gap-3">
          {POALIM_OPTIONS.map(({ name, label, description }) => (
            <div key={name} className="flex gap-3">
              <Checkbox
                id={`${formId}-${name}`}
                className="mt-0.5"
                checked={options?.[name] ?? false}
                onCheckedChange={checked => setOption(name, checked === true)}
                aria-describedby={`${formId}-${name}-help`}
              />
              <div className="text-sm">
                <label htmlFor={`${formId}-${name}`} className="cursor-pointer font-medium">
                  {label}
                </label>
                <p id={`${formId}-${name}-help`} className="text-hc-fg-2">
                  {description}
                </p>
              </div>
            </div>
          ))}
        </div>
      )}
      {error && (
        <Banner tone="danger" role="alert">
          {error}
        </Banner>
      )}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" disabled={saving}>
          {saving ? 'Saving…' : source ? 'Save changes' : 'Add source'}
        </Button>
      </DialogFooter>
    </form>
  );
}
