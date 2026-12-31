import { useState, type ReactElement } from 'react';
import { toast } from 'sonner';
import { useVaultData } from '../contexts/vault-data.js';
import { createSource, errorMessage, updateSource } from '../lib/api.js';
import {
  SOURCE_LABELS,
  type ConfigurableSourceType,
  type SourceConfig,
} from '../lib/source-types.js';
import { sourceName } from '../lib/sources.js';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from './accounter.js';
import { SourceForm } from './source-form.js';

const CHOICES: { label: string; types: ConfigurableSourceType[] }[] = [
  { label: 'Banks', types: ['poalim', 'leumi', 'discount', 'otsar-hahayal'] },
  { label: 'Cards', types: ['isracard', 'amex', 'cal', 'max'] },
  { label: 'Payments', types: ['payoneer'] },
];

function ChooseType({
  onChoose,
}: {
  onChoose: (type: ConfigurableSourceType) => void;
}): ReactElement {
  return (
    <div className="grid gap-5">
      {CHOICES.map(({ label, types }) => (
        <div key={label} role="group" aria-label={label}>
          <p className="hc-overline mb-2 text-hc-fg-3">{label}</p>
          <div className="grid grid-cols-2 gap-2">
            {types.map(type => (
              <Button
                key={type}
                variant="outline"
                className="justify-start"
                onClick={() => onChoose(type)}
              >
                {SOURCE_LABELS[type]}
              </Button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/** Adds a source, once its bank is chosen, or edits one. */
export function SourceDialog({
  source,
  onClose,
}: {
  /** The source to edit. A new one has none. */
  source?: SourceConfig;
  onClose: () => void;
}): ReactElement {
  const { apply } = useVaultData();
  const [type, setType] = useState<ConfigurableSourceType | null>(source?.type ?? null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(data: Record<string, unknown>) {
    setSaving(true);
    setError(null);
    try {
      const sources = source
        ? await updateSource<SourceConfig>(source.id, data)
        : await createSource<SourceConfig>({ ...data, type });
      apply({ sources });
      toast.success(source ? 'Source updated' : `${SOURCE_LABELS[type!]} added`);
      onClose();
    } catch (e) {
      setError(
        errorMessage(
          e,
          source
            ? 'Could not save the changes. Please try again.'
            : 'Could not add the source. Please try again.',
        ),
      );
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={open => !open && onClose()}>
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-[480px]"
        // A click beside the form would throw away what was typed into it.
        onInteractOutside={event => type && event.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>
            {source
              ? `Edit ${sourceName(source)}`
              : type
                ? `Add ${SOURCE_LABELS[type]}`
                : 'Add a source'}
          </DialogTitle>
          <DialogDescription>
            {type
              ? 'The login is kept in your encrypted vault file.'
              : 'Which login do you want to read?'}
          </DialogDescription>
        </DialogHeader>
        {type ? (
          <SourceForm
            type={type}
            source={source}
            saving={saving}
            error={error}
            onSave={data => void save(data)}
            onCancel={onClose}
          />
        ) : (
          <ChooseType onChoose={setType} />
        )}
      </DialogContent>
    </Dialog>
  );
}
