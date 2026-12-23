import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog.js';
import { t } from '../../../../i18n/index.js';
import { type Template } from '../utils/types.js';

type Props = {
  applyTemplate: (template: Template) => void;
  pendingTemplate: Template | null;
  setPendingTemplate: (template: Template | null) => void;
  templateSwitchDialogOpen: boolean;
  setTemplateSwitchDialogOpen: (open: boolean) => void;
};

export function DirtyTemplateSwitchConfirmation({
  applyTemplate,
  pendingTemplate,
  setPendingTemplate,
  templateSwitchDialogOpen,
  setTemplateSwitchDialogOpen,
}: Props) {
  const handleTemplateSwitchConfirm = () => {
    if (pendingTemplate) {
      applyTemplate(pendingTemplate);
    }
    setTemplateSwitchDialogOpen(false);
    setPendingTemplate(null);
  };

  return (
    <AlertDialog open={templateSwitchDialogOpen} onOpenChange={setTemplateSwitchDialogOpen}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('Unsaved changes')}</AlertDialogTitle>
          <AlertDialogDescription>
            {t('Loading a template will discard your unsaved changes. Continue?')}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel
            onClick={() => {
              setTemplateSwitchDialogOpen(false);
              setPendingTemplate(null);
            }}
          >
            {t('Cancel')}
          </AlertDialogCancel>
          <AlertDialogAction onClick={handleTemplateSwitchConfirm}>
            {t('Continue')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
