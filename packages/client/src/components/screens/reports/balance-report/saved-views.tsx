import { useRef, useState, type ReactElement } from 'react';
import { Bookmark, Check, Plus, Trash2 } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { graphql } from 'react-relay';
import type { RecordSourceSelectorProxy } from 'relay-runtime';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { formatTimelessDate } from '../../../../helpers/dates.js';
import { useApiMutation } from '../../../../hooks/use-api-mutation.js';
import { t } from '../../../../i18n/index.js';
import { cn } from '../../../../lib/utils.js';
import type { savedViewsDeleteMutation } from '../../../../relay/__generated__/savedViewsDeleteMutation.graphql.js';
import type { SavedViewsQuery } from '../../../../relay/__generated__/SavedViewsQuery.graphql.js';
import type { savedViewsSaveMutation } from '../../../../relay/__generated__/savedViewsSaveMutation.graphql.js';
import { RelayProvider } from '../../../../relay/relay-provider.js';
import { prefetchSectionQuery, useSectionQuery } from '../../../../relay/section-query.js';
import type { MutationNode } from '../../../../relay/use-mutation.js';
import { AccounterBarSpinner } from '../../../ui/accounter-spinner.js';
import { Button } from '../../../ui/button.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../ui/dialog.js';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '../../../ui/form.js';
import { Input } from '../../../ui/input.js';
import { Popover, PopoverContent, PopoverTrigger } from '../../../ui/popover.js';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../ui/select.js';
import {
  applySavedView,
  movingRangesOf,
  savedViewSettings,
  type MovingRange,
} from './saved-view-settings.js';
import { balanceReportHref, type BalanceReportFilter } from './utils.js';

/** The user's own views, by name. Asked for when the pointer reaches the button, not before. */
const savedViewsQuery = graphql`
  query SavedViewsQuery {
    savedReportViews(report: BALANCE) {
      id
      name
      settings
    }
  }
`;

const saveMutation: MutationNode<savedViewsSaveMutation> = graphql`
  mutation savedViewsSaveMutation($name: String!, $settings: String!) {
    saveReportView(input: { report: BALANCE, name: $name, settings: $settings }) {
      id
      name
      settings
    }
  }
`;

const deleteMutation: MutationNode<savedViewsDeleteMutation> = graphql`
  mutation savedViewsDeleteMutation($id: UUID!) {
    deleteReportView(id: $id)
  }
`;

type SavedView = SavedViewsQuery['response']['savedReportViews'][number];

const LIST_FIELD = 'savedReportViews';
const LIST_ARGS = { report: 'BALANCE' };

/** Puts a view just saved into the list the store holds, where its name belongs. */
function addToList(store: RecordSourceSelectorProxy): void {
  const saved = store.getRootField('saveReportView');
  const list = store.getRoot().getLinkedRecords(LIST_FIELD, LIST_ARGS);
  if (!saved || !list) {
    return;
  }
  const name = (view: (typeof list)[number]) => String(view.getValue('name'));
  store.getRoot().setLinkedRecords(
    [...list.filter(view => view.getDataID() !== saved.getDataID()), saved].sort((a, b) =>
      name(a).localeCompare(name(b), undefined, { sensitivity: 'base' }),
    ),
    LIST_FIELD,
    LIST_ARGS,
  );
}

function removeFromList(store: RecordSourceSelectorProxy, id: string): void {
  const list = store.getRoot().getLinkedRecords(LIST_FIELD, LIST_ARGS);
  if (list) {
    store.getRoot().setLinkedRecords(
      list.filter(view => view.getValue('id') !== id),
      LIST_FIELD,
      LIST_ARGS,
    );
  }
}

/** Saves a view under a name, in place of the user's view of that name if there is one. */
function useSaveView() {
  return useApiMutation({
    mutation: saveMutation,
    notificationId: 'save-report-view',
    loadingMessage: t('Saving the view'),
    errorMessage: t('Error saving the view'),
    successToast: (_result, { name }) => ({
      description: t('The view "{name}" was saved', { name }),
    }),
    updater: () => addToList,
  });
}

/** Deletes a view. The notice that says so can put it back. */
function useDeleteView(putBack: (view: SavedView) => void) {
  // The mutation knows the id alone; the notice needs the rest of the view.
  const deleted = useRef(new Map<string, SavedView>());
  const { execute } = useApiMutation({
    mutation: deleteMutation,
    notificationId: ({ id }) => `delete-report-view-${id}`,
    loadingMessage: t('Deleting the view'),
    errorMessage: t('Error deleting the view'),
    successToast: (_result, { id }) => {
      const view = deleted.current.get(id);
      return {
        description: t('The view "{name}" was deleted', { name: view?.name ?? '' }),
        duration: 8000,
        ...(view ? { action: { label: t('Undo'), onClick: () => putBack(view) } } : {}),
      };
    },
    updater:
      ({ id }) =>
      store =>
        removeFromList(store, id),
  });
  return (view: SavedView) => {
    deleted.current.set(view.id, view);
    void execute({ id: view.id });
  };
}

const MOVING_RANGE_LABELS: Record<MovingRange, string> = {
  'last-12-months': t('Last 12 months'),
  'this-year': t('This year'),
  'last-3-years': t('Last 3 years'),
};

interface SavedViewsProps {
  filter: BalanceReportFilter;
  setFilter: (filter: BalanceReportFilter) => void;
  /** Starts another report, for the pointer reaching the view that asks for it. */
  prefetchReport: (filter: BalanceReportFilter) => void;
}

/** The user's named sets of filters: open one, delete one, or save the ones on the screen. */
export function SavedViews(props: SavedViewsProps): ReactElement {
  // The filter bar is drawn by the layout, outside the report's own provider.
  return (
    <RelayProvider>
      <SavedViewsMenu {...props} />
    </RelayProvider>
  );
}

function SavedViewsMenu({ filter, setFilter, prefetchReport }: SavedViewsProps): ReactElement {
  const [isOpen, setIsOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const { fetching, execute: save } = useSaveView();
  const deleteView = useDeleteView(({ name, settings }) => void save({ name, settings }));
  const prefetch = () => void prefetchSectionQuery<SavedViewsQuery>(savedViewsQuery, {});

  return (
    <>
      <Popover open={isOpen} onOpenChange={setIsOpen}>
        <PopoverTrigger asChild>
          <Button variant="outline" size="sm" onPointerEnter={prefetch} onFocus={prefetch}>
            <Bookmark className="size-4" />
            {t('Views')}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="p-1" aria-label={t('Saved views')}>
          <ViewsList
            filter={filter}
            open={next => {
              setIsOpen(false);
              setFilter(next);
            }}
            prefetchReport={prefetchReport}
            deleteView={deleteView}
          />
          <div className="mt-1 border-t pt-1">
            <Button
              variant="ghost"
              size="sm"
              className="w-full justify-start"
              onClick={() => {
                setIsOpen(false);
                setIsSaving(true);
              }}
            >
              <Plus className="size-4" />
              {t('Save this view')}
            </Button>
          </div>
        </PopoverContent>
      </Popover>
      <Dialog open={isSaving} onOpenChange={setIsSaving}>
        <DialogContent>
          <SaveViewForm
            filter={filter}
            fetching={fetching}
            cancel={() => setIsSaving(false)}
            save={async (name, settings) => {
              if (await save({ name, settings })) {
                setIsSaving(false);
              }
            }}
          />
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Mounted with the open menu, so it reads what the pointer already asked for. */
function ViewsList({
  filter,
  open,
  prefetchReport,
  deleteView,
}: {
  filter: BalanceReportFilter;
  open: (filter: BalanceReportFilter) => void;
  prefetchReport: (filter: BalanceReportFilter) => void;
  deleteView: (view: SavedView) => void;
}): ReactElement {
  const [{ data, fetching, error }] = useSectionQuery<SavedViewsQuery>(
    savedViewsQuery,
    {},
    { quiet: true },
  );
  const views = data?.savedReportViews;
  if (!views) {
    return (
      <div className="flex justify-center p-3 text-sm text-muted-foreground">
        {fetching || !error ? (
          <AccounterBarSpinner />
        ) : (
          t('The saved views could not be read. Close this and open it to try again.')
        )}
      </div>
    );
  }
  if (views.length === 0) {
    return (
      <p className="p-3 text-sm text-muted-foreground">
        {t('No saved views yet. Set the filters you want to come back to, then save them here.')}
      </p>
    );
  }
  const current = balanceReportHref(filter);
  return (
    <ul className="max-h-80 overflow-y-auto">
      {views.map(view => {
        const next = applySavedView(view.settings, filter);
        const isCurrent = balanceReportHref(next) === current;
        return (
          <li key={view.id} className="flex items-center">
            <Button
              variant="ghost"
              size="sm"
              className="min-w-0 flex-1 justify-start"
              aria-pressed={isCurrent}
              onClick={() => open(next)}
              // Not on focus: the menu opens with its first view focused, chosen or not.
              onPointerEnter={() => prefetchReport(next)}
            >
              <Check className={cn('size-4', !isCurrent && 'invisible')} />
              <span className="truncate" dir="auto">
                {view.name}
              </span>
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="text-muted-foreground"
              aria-label={t('Delete the view {name}', { name: view.name })}
              onClick={() => deleteView(view)}
            >
              <Trash2 className="size-4" />
            </Button>
          </li>
        );
      })}
    </ul>
  );
}

const MAX_NAME_LENGTH = 60;
const saveViewSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, t('Give the view a name'))
    .refine(name => [...name].length <= MAX_NAME_LENGTH, {
      message: t('Up to {count} characters', { count: MAX_NAME_LENGTH }),
    }),
  dates: z.enum(['none', 'fixed', 'last-12-months', 'this-year', 'last-3-years']),
});

function SaveViewForm({
  filter,
  fetching,
  cancel,
  save,
}: {
  filter: BalanceReportFilter;
  fetching: boolean;
  cancel: () => void;
  save: (name: string, settings: string) => Promise<void>;
}): ReactElement {
  const form = useForm<z.infer<typeof saveViewSchema>>({
    resolver: zodResolver(saveViewSchema),
    defaultValues: { name: '', dates: 'none' },
  });
  const [{ data }] = useSectionQuery<SavedViewsQuery>(savedViewsQuery, {}, { quiet: true });
  const typed = form.watch('name').trim().toLowerCase();
  const replaced = data?.savedReportViews.find(({ name }) => name.toLowerCase() === typed);

  return (
    <Form {...form}>
      <form
        className="space-y-4"
        onSubmit={form.handleSubmit(({ name, dates }) =>
          save(name, savedViewSettings(filter, dates)),
        )}
      >
        <DialogHeader>
          <DialogTitle>{t('Save this view')}</DialogTitle>
          <DialogDescription>
            {t('Keeps the filters, the period and the comparison under a name. Only you see it.')}
          </DialogDescription>
        </DialogHeader>
        <FormField
          control={form.control}
          name="name"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('Name')}</FormLabel>
              <FormControl>
                <Input {...field} dir="auto" autoComplete="off" />
              </FormControl>
              {replaced && (
                <FormDescription>
                  {t('This replaces your view "{name}".', { name: replaced.name })}
                </FormDescription>
              )}
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="dates"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('Dates')}</FormLabel>
              <Select value={field.value} onValueChange={field.onChange}>
                <FormControl>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                </FormControl>
                <SelectContent>
                  <SelectItem value="none">{t('The ones the report is showing')}</SelectItem>
                  {movingRangesOf(filter).map(range => (
                    <SelectItem key={range} value={range}>
                      {MOVING_RANGE_LABELS[range]}
                    </SelectItem>
                  ))}
                  <SelectItem value="fixed">
                    <span dir="ltr">
                      {formatTimelessDate(filter.fromDate, 'dd/MM/yyyy')} –{' '}
                      {formatTimelessDate(filter.toDate, 'dd/MM/yyyy')}
                    </span>
                  </SelectItem>
                </SelectContent>
              </Select>
              <FormDescription>
                {field.value === 'none'
                  ? t('Opening the view leaves the dates as they are.')
                  : field.value === 'fixed'
                    ? t('The view always opens on these dates.')
                    : t('The view moves on with the calendar.')}
              </FormDescription>
            </FormItem>
          )}
        />
        <DialogFooter>
          <Button type="button" variant="outline" onClick={cancel}>
            {t('Cancel')}
          </Button>
          <Button type="submit" disabled={fetching}>
            {replaced ? t('Replace') : t('Save')}
          </Button>
        </DialogFooter>
      </form>
    </Form>
  );
}
