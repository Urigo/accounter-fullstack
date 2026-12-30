import { forwardRef, useCallback, useImperativeHandle, useState } from 'react';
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
import type { DynamicReportSnapshotInput } from '../../../../gql/schema-types.js';
import { textDirection } from '../../../../helpers/text-direction.js';
import { useInsertDynamicReportTemplate } from '../../../../hooks/use-insert-dynamic-report-template.js';
import { t } from '../../../../i18n/index.js';
import { serializeReportTree } from '../utils/template-serialization.js';
import { type CustomData, type FlatNode, type Template } from '../utils/types.js';

export interface SaveAsNewTemplateDialogRef {
  duplicateTemplate: (template: Template) => void;
  saveAsNew: () => void;
}

type Props = {
  setSelectedTemplateName: (name: string | null) => void;
  refetchAllTemplates: () => void;
  setIsDirty: (dirty: boolean) => void;
  setCurrentTemplate: (template: Template | null) => void;
  reportTree: FlatNode<CustomData>[];
  /** Baseline for the new template: the figures on screen, and the period they cover. */
  snapshot: DynamicReportSnapshotInput;
};

export const SaveAsNewTemplateDialog = forwardRef<SaveAsNewTemplateDialogRef, Props>(
  function SaveAsNewTemplateDialog(
    {
      setSelectedTemplateName,
      refetchAllTemplates,
      setIsDirty,
      setCurrentTemplate,
      reportTree,
      snapshot,
    }: Props,
    ref,
  ) {
    const [saveAsDialogOpen, setSaveAsDialogOpen] = useState(false);
    const [saveAsName, setSaveAsName] = useState('');

    const { insertDynamicReportTemplate } = useInsertDynamicReportTemplate();

    const handleDuplicateTemplate = useCallback((template: Template) => {
      setSaveAsName(t('Copy of {name}', { name: template.name }));
      setSaveAsDialogOpen(true);
    }, []);

    const handleSaveAsNew = useCallback(() => {
      setSaveAsName('');
      setSaveAsDialogOpen(true);
    }, []);

    useImperativeHandle(ref, () => ({
      duplicateTemplate: handleDuplicateTemplate,
      saveAsNew: handleSaveAsNew,
    }));

    const handleSaveAsSubmit = async () => {
      if (!saveAsName.trim()) return;
      const serialized = serializeReportTree(reportTree);
      const result = await insertDynamicReportTemplate({
        name: saveAsName.trim(),
        template: serialized,
        snapshot,
      });
      if (result) {
        setCurrentTemplate({
          id: result.id,
          name: result.name,
          lastUpdated: new Date(),
          isLocked: false,
        });
        setSelectedTemplateName(result.name);
        setIsDirty(false);
        refetchAllTemplates();
      }
      setSaveAsDialogOpen(false);
      setSaveAsName('');
    };

    return (
      <Dialog open={saveAsDialogOpen} onOpenChange={setSaveAsDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('Save as New Template')}</DialogTitle>
            <DialogDescription>{t('Enter a name for the new template.')}</DialogDescription>
          </DialogHeader>
          <form
            className="grid gap-4"
            onSubmit={e => {
              e.preventDefault();
              void handleSaveAsSubmit();
            }}
          >
            <div className="py-4">
              <Label htmlFor="save-as-name">{t('Template Name')}</Label>
              <Input
                id="save-as-name"
                dir={textDirection(saveAsName, undefined)}
                value={saveAsName}
                onChange={e => setSaveAsName(e.target.value)}
                className="mt-2"
                placeholder={t('Enter template name...')}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setSaveAsDialogOpen(false)}>
                {t('Cancel')}
              </Button>
              <Button type="submit" disabled={!saveAsName.trim()}>
                {t('Save')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    );
  },
);
