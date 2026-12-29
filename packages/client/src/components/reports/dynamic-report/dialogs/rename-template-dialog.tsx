import {
  forwardRef,
  useCallback,
  useImperativeHandle,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react';
import { Button } from '@/components/ui/button.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog.js';
import { Input } from '@/components/ui/input.js';
import { Label } from '@/components/ui/label.js';
import { useUpdateDynamicReportTemplateName } from '../../../../hooks/use-update-dynamic-report-template-name.js';
import { t } from '../../../../i18n/index.js';
import { type Template } from '../utils/types.js';

export interface RenameTemplateDialogRef {
  renameTemplate: () => void;
}

type Props = {
  setSelectedTemplateName: (name: string) => void;
  refetchAllTemplates: () => void;
  currentTemplate: Template | null;
  setCurrentTemplate: Dispatch<SetStateAction<Template | null>>;
  onRenamed?: (from: string, to: string) => void;
};

export const RenameTemplateDialog = forwardRef<RenameTemplateDialogRef, Props>(
  function RenameTemplateDialog(
    {
      setSelectedTemplateName,
      refetchAllTemplates,
      currentTemplate,
      setCurrentTemplate,
      onRenamed,
    }: Props,
    ref,
  ) {
    const [templateRenameDialogOpen, setTemplateRenameDialogOpen] = useState(false);
    const [templateRenameValue, setTemplateRenameValue] = useState('');

    const { updateDynamicReportTemplateName } = useUpdateDynamicReportTemplateName();

    const handleRenameTemplate = useCallback(() => {
      if (!currentTemplate) return;
      setTemplateRenameValue(currentTemplate.name);
      setTemplateRenameDialogOpen(true);
    }, [currentTemplate]);

    useImperativeHandle(ref, () => ({
      renameTemplate: handleRenameTemplate,
    }));

    const handleRenameTemplateSubmit = async () => {
      if (!currentTemplate || !templateRenameValue.trim()) return;
      const result = await updateDynamicReportTemplateName({
        name: currentTemplate.name,
        newName: templateRenameValue.trim(),
      });
      if (result) {
        onRenamed?.(currentTemplate.name, result.name);
        setCurrentTemplate((prev: Template | null) =>
          prev ? ({ ...prev, id: result.id, name: result.name } as Template) : null,
        );
        setSelectedTemplateName(result.name);
        refetchAllTemplates();
      }
      setTemplateRenameDialogOpen(false);
      setTemplateRenameValue('');
    };

    return (
      <Dialog open={templateRenameDialogOpen} onOpenChange={setTemplateRenameDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('Rename Template')}</DialogTitle>
            <DialogDescription>{t('Enter a new name for this template.')}</DialogDescription>
          </DialogHeader>
          <form
            className="grid gap-4"
            onSubmit={e => {
              e.preventDefault();
              void handleRenameTemplateSubmit();
            }}
          >
            <div className="py-4">
              <Label htmlFor="template-rename-input">{t('Name')}</Label>
              <Input
                id="template-rename-input"
                value={templateRenameValue}
                onChange={e => setTemplateRenameValue(e.target.value)}
                className="mt-2"
              />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setTemplateRenameDialogOpen(false)}
              >
                {t('Cancel')}
              </Button>
              <Button type="submit" disabled={!templateRenameValue.trim()}>
                {t('Save')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    );
  },
);
