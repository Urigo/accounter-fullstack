import { useState, type ReactElement } from 'react';
import { t } from '../../../../i18n/index.js';
import { Alert, AlertDescription } from '../../../ui/alert.js';
import { Button } from '../../../ui/button.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../../../ui/dialog.js';
import { Textarea } from '../../../ui/textarea.js';
import { formatSettings, parseStructure } from './settings-draft.js';
import type { StatementsSettings } from './settings-types.js';

type Props = {
  settings: StatementsSettings;
  /** Takes the edited settings into the draft; nothing is saved until the screen's Save */
  onApply: (settings: StatementsSettings) => void;
};

/**
 * The whole settings as JSON, for what the editor has no controls for yet: the rows themselves,
 * what a subtotal adds up, and the prior-year overrides.
 */
export function StructureDialog({ settings, onApply }: Props): ReactElement {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [problem, setProblem] = useState<string | null>(null);

  const apply = () => {
    const result = parseStructure(text);
    if (result.settings) {
      onApply(result.settings);
      setOpen(false);
      return;
    }
    setProblem(
      result.problem === 'json'
        ? t('This is not valid JSON, so nothing was changed.')
        : t(
            'This JSON is not shaped like the statements settings (statements, notes, approval and the rest), so nothing was changed.',
          ),
    );
  };

  return (
    <Dialog
      open={open}
      onOpenChange={next => {
        if (next) {
          setText(formatSettings(settings));
          setProblem(null);
        }
        setOpen(next);
      }}
    >
      <DialogTrigger asChild>
        <Button type="button" variant="outline" data-testid="open-structure">
          {t('Structure (advanced)')}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{t('Structure of the statements')}</DialogTitle>
          <DialogDescription>
            {t(
              'The whole settings as JSON. For now this is how rows are added or removed, what a subtotal adds up is changed, and prior-year figures are overridden. Applying changes the draft; nothing is saved until you save.',
            )}
          </DialogDescription>
        </DialogHeader>
        <Textarea
          dir="ltr"
          spellCheck={false}
          className="h-96 max-h-[60vh] field-sizing-fixed overflow-auto font-mono text-xs"
          aria-label={t('Settings as JSON')}
          data-testid="structure-json"
          value={text}
          onChange={event => {
            setText(event.target.value);
            setProblem(null);
          }}
        />
        {problem && (
          <Alert variant="destructive" data-testid="structure-problem">
            <AlertDescription>{problem}</AlertDescription>
          </Alert>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setOpen(false)}>
            {t('Cancel')}
          </Button>
          <Button type="button" data-testid="apply-structure" onClick={apply}>
            {t('Apply to the draft')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
