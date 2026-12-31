import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import type { FieldValues, SubmitHandler, UseFormReturn } from 'react-hook-form';
import {
  askToDiscardChanges,
  useUnsavedChangesGuard,
} from '../../../hooks/use-unsaved-changes-guard.js';
import { direction, t } from '../../../i18n/index.js';
import { cn } from '../../../lib/utils.js';
import { PortalContainerContext } from '../../../providers/portal-container.js';
import { AccounterSpinner } from '../../ui/accounter-spinner.js';
import { Alert, AlertDescription, AlertTitle } from '../../ui/alert.js';
import { Button } from '../../ui/button.js';
import { Form } from '../../ui/form.js';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '../../ui/sheet.js';
import { Spinner } from '../../ui/spinner.js';

const DISCARD_MESSAGE = t('You have unsaved changes in this form. Discard them and close it?');

type FormPanelControls = {
  /** Closes the panel, asking first when the form holds unsaved changes. */
  requestClose: () => void;
  setUnsaved: (unsaved: boolean) => void;
};

const FormPanelContext = createContext<FormPanelControls | null>(null);

const WIDTHS = {
  md: 'sm:max-w-xl',
  lg: 'sm:max-w-3xl',
  xl: 'sm:max-w-6xl',
};

type FormPanelProps = {
  onClose: () => void;
  title: string;
  /** What is being edited: a name, an id. */
  description?: ReactNode;
  /** Icon buttons that act on the whole record, next to the close button. */
  actions?: ReactNode;
  size?: keyof typeof WIDTHS;
  children: ReactNode;
};

/**
 * The side panel the create and edit forms open in: a header that says what is being edited, and
 * under it a `FormPanelForm`, whose fields scroll between the header and the buttons.
 *
 * Mounted is open. Closing it with unsaved changes (Escape, a click outside, the close button,
 * Cancel) asks first; a form that has saved calls `onClose` itself.
 */
export function FormPanel({
  onClose,
  title,
  description,
  actions,
  size = 'md',
  children,
}: FormPanelProps): ReactElement {
  // Popovers of the fields open inside the panel, which traps focus: see `usePortalContainer`.
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const unsavedRef = useRef(false);

  const requestClose = useCallback(() => {
    if (!unsavedRef.current) {
      onClose();
      return;
    }
    void askToDiscardChanges(DISCARD_MESSAGE).then(discard => {
      if (discard) {
        onClose();
      }
    });
  }, [onClose]);

  const controls = useMemo(
    () => ({
      requestClose,
      setUnsaved: (unsaved: boolean) => {
        unsavedRef.current = unsaved;
      },
    }),
    [requestClose],
  );

  return (
    <Sheet open onOpenChange={open => !open && requestClose()}>
      <SheetContent
        side={direction === 'rtl' ? 'left' : 'right'}
        className={cn('w-full gap-0 bg-hc-surface', WIDTHS[size])}
        // The panel is often opened from a clickable row, which React's events would reach.
        onClick={event => event.stopPropagation()}
        onOpenAutoFocus={event => {
          // Not the first button of the header, which is what Radix would pick.
          event.preventDefault();
          (event.currentTarget as HTMLElement | null)?.focus();
        }}
      >
        <header className="flex items-start gap-4 border-b py-4 ps-6 pe-12">
          <div className="min-w-0 flex-1 space-y-1">
            <SheetTitle className="text-lg">{title}</SheetTitle>
            <SheetDescription asChild>
              <div className="flex min-h-5 flex-wrap items-center gap-x-3 gap-y-1">
                {description}
              </div>
            </SheetDescription>
          </div>
          {actions && <div className="-mt-1.5 flex shrink-0 items-center gap-1">{actions}</div>}
        </header>
        <PortalContainerContext.Provider value={container}>
          <FormPanelContext.Provider value={controls}>{children}</FormPanelContext.Provider>
        </PortalContainerContext.Provider>
        <div ref={setContainer} />
      </SheetContent>
    </Sheet>
  );
}

/** What a panel shows until its record is there, and instead of it when it could not be read. */
export function FormPanelPlaceholder({ failed }: { failed: boolean }): ReactElement {
  return (
    <div className="flex flex-1 flex-col items-center justify-center p-6">
      {failed ? (
        <Alert variant="destructive">
          <AlertTitle>{t('Error')}</AlertTitle>
          <AlertDescription>
            {t("Couldn't load the details to edit. Close and try again.")}
          </AlertDescription>
        </Alert>
      ) : (
        <AccounterSpinner />
      )}
    </div>
  );
}

type FormPanelFormProps<TValues extends FieldValues> = {
  form: UseFormReturn<TValues>;
  onSubmit: SubmitHandler<TValues>;
  saving: boolean;
  submitLabel?: string;
  /** Another way to finish the form, next to the submit button; it gets whether it may be used. */
  otherAction?: (canSave: boolean) => ReactNode;
  /** Beside the fields where there is room for it, such as the scan of a document. */
  aside?: ReactNode;
  children: ReactNode;
};

/** The form of a `FormPanel`. ⌘/Ctrl + Enter saves from any field. */
export function FormPanelForm<TValues extends FieldValues>({
  form,
  onSubmit,
  saving,
  submitLabel = t('Save'),
  otherAction,
  aside,
  children,
}: FormPanelFormProps<TValues>): ReactElement {
  const panel = useContext(FormPanelContext);
  const { dirtyFields } = form.formState;
  const unsaved = Object.keys(dirtyFields).length > 0;
  const canSave = unsaved && !saving;

  useEffect(() => {
    panel?.setUnsaved(unsaved);
    return () => panel?.setUnsaved(false);
  }, [panel, unsaved]);
  useUnsavedChangesGuard(unsaved, DISCARD_MESSAGE);

  const onKeyDown = (event: KeyboardEvent<HTMLFormElement>): void => {
    if (
      event.key === 'Enter' &&
      (event.metaKey || event.ctrlKey) &&
      canSave &&
      // React also brings the events of a dialog opened from the form.
      event.currentTarget.contains(event.target as Node)
    ) {
      event.preventDefault();
      event.currentTarget.requestSubmit();
    }
  };

  return (
    <Form {...form}>
      {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- a shortcut for the Save button */}
      <form
        className="flex min-h-0 flex-1 flex-col"
        onKeyDown={onKeyDown}
        onSubmit={event => {
          event.stopPropagation();
          // The submit of a dialog opened from the form bubbles here through React.
          if (event.target === event.currentTarget) {
            void form.handleSubmit(onSubmit)(event);
          }
        }}
      >
        <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
          <div className="@container min-w-0 flex-1 divide-y overflow-y-auto px-6">{children}</div>
          {aside}
        </div>
        <footer className="flex flex-wrap items-center justify-end gap-3 border-t px-6 py-3">
          <p role="status" className="me-auto text-sm text-hc-fg-2">
            {unsaved ? t('Unsaved changes') : ''}
          </p>
          <Button type="button" variant="outline" onClick={() => panel?.requestClose()}>
            {t('Cancel')}
          </Button>
          {otherAction?.(canSave)}
          <Button type="submit" disabled={!canSave}>
            {saving && <Spinner />}
            {submitLabel}
          </Button>
        </footer>
      </form>
    </Form>
  );
}
