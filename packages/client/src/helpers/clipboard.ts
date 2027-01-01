import { toast } from 'sonner';
import { t } from '../i18n/index.js';

/** Resolves to whether it was copied. A browser can refuse, and then the person is told. */
export const writeToClipboard = async (text: string): Promise<boolean> => {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (error) {
    console.error('Copying to the clipboard failed:', error);
    toast.error(t('Not copied: the browser did not allow it.'));
    return false;
  }
};
