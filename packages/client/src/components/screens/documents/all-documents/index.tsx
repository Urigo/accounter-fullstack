import { useCallback, useContext, useEffect, useMemo, useState, type ReactElement } from 'react';
import { useQuery } from 'urql';
import {
  DocumentsScreenDocument,
  type DocumentsFilters as DocumentsFiltersType,
} from '../../../../gql/graphql.js';
import { isObjectEmpty } from '../../../../helpers/form.js';
import { useUrlFilterState } from '../../../../hooks/use-url-filter-state.js';
import { t } from '../../../../i18n/index.js';
import { FiltersContext } from '../../../../providers/filters-context.js';
import { itemDiscussionsOf } from '../../../charges/discussions/discussion-counter.js';
import {
  ItemDiscussionsDialog,
  type DiscussionTarget,
} from '../../../charges/discussions/item-discussions-dialog.js';
import {
  DataTablePagination,
  EditDocumentModal,
  UploadDocumentsModal,
} from '../../../common/index.js';
import { DocumentsDataTable, usePaginatedDocumentsTable } from '../../../documents-table/index.js';
import { PageLayout } from '../../../layout/page-layout.js';
import { AccounterBarSpinner } from '../../../ui/accounter-spinner.js';
import { Button } from '../../../ui/button.js';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '../../../ui/dropdown-menu.js';
import { DOCUMENTS_FILTER_PARAM, documentsFilterUrlSchema } from './documents-filter-schema.js';
import { DocumentsFilters } from './documents-filters.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query DocumentsScreen($filters: DocumentsFilters!) {
    documentsByFilters(filters: $filters) {
      id
      discussionSummary {
        total
        open
      }
      ...TableDocumentsRowFields
    }
  }
`;

export const DocumentsReport = (): ReactElement => {
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [filter, setFilter] = useUrlFilterState<DocumentsFiltersType>(
    DOCUMENTS_FILTER_PARAM,
    documentsFilterUrlSchema,
  );
  // Nothing is fetched until a filter is applied — every filter the dialog applies carries at
  // least its date range, and an unfiltered query would load every document.
  const isFilterApplied = !isObjectEmpty(filter);
  const { setFiltersContext } = useContext(FiltersContext);

  const [{ data, fetching }, refetchDocuments] = useQuery({
    query: DocumentsScreenDocument,
    variables: {
      filters: filter,
    },
    pause: true,
  });

  // refetch documents on filter change
  useEffect(() => {
    if (isFilterApplied) {
      refetchDocuments();
    }
  }, [isFilterApplied, filter, refetchDocuments]);

  // Back to an entry with no filter (or "Clear"): don't keep showing the last filter's results.
  const documents = isFilterApplied ? data?.documentsByFilters : undefined;
  const documentsProps = useMemo(() => documents ?? [], [documents]);

  // Stable identity: the hook memoizes its row data on it, so an inline arrow would rebuild every row
  // on every render.
  const onDocumentChange = useCallback(
    (): void => refetchDocuments({ requestPolicy: 'network-only' }),
    [refetchDocuments],
  );

  // The counter on a row opens that document's discussions. The dialog lives here, not in the
  // table: the table gives way to a spinner while the documents are read again.
  const [discussionTarget, setDiscussionTarget] = useState<DiscussionTarget | null>(null);
  const openDocumentDiscussions = useCallback(
    (documentId: string): void => setDiscussionTarget({ kind: 'document', id: documentId }),
    [],
  );
  const closeDiscussions = useCallback((): void => setDiscussionTarget(null), []);
  const discussions = useMemo(
    () => itemDiscussionsOf(documentsProps, openDocumentDiscussions),
    [documentsProps, openDocumentDiscussions],
  );

  const { table, editDocumentId, closeEditDocument } = usePaginatedDocumentsTable({
    documentsProps,
    onChange: onDocumentChange,
    withChargeLink: true,
    withSelection: true,
    discussions,
    // This screen hosts a `DataTablePagination`, so it is one of the few documents tables that
    // opts into paging. 100 is the largest size that bar offers, so its size `Select` renders the
    // value rather than showing blank.
    pageSize: 100,
  });

  // `useTable` hands back a fresh object on every render, so it must not be an effect dependency:
  // the effect would re-run on every render, and setting the filters context re-renders this
  // screen, looping forever ("Maximum update depth exceeded"). Depend instead on the pagination
  // primitives the bar actually reads.
  const { pageIndex, pageSize } = table.state.pagination;
  const pageCount = table.getPageCount();

  useEffect(() => {
    setFiltersContext(
      <div className="flex flex-row gap-x-5">
        <DataTablePagination table={table} />
        <DocumentsFilters
          filter={filter}
          setFilter={setFilter}
          initiallyOpened={!isFilterApplied}
        />
      </div>,
    );
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- `table` is a fresh object on every render (see above)
  }, [
    fetching,
    filter,
    isFilterApplied,
    setFiltersContext,
    setFilter,
    pageIndex,
    pageSize,
    pageCount,
  ]);

  return (
    <PageLayout
      title={t('Documents')}
      description={t('All documents')}
      headerActions={
        <div className="flex items-center py-4 gap-4">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button className="ms-auto">{t('Columns')}</Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {table
                .getAllColumns()
                .filter(column => column.getCanHide())
                .map(column => {
                  return (
                    <DropdownMenuCheckboxItem
                      key={column.id}
                      className="capitalize"
                      checked={column.getIsVisible()}
                      onCheckedChange={value => column.toggleVisibility(!!value)}
                    >
                      {column.id}
                    </DropdownMenuCheckboxItem>
                  );
                })}
            </DropdownMenuContent>
          </DropdownMenu>
          <Button onClick={() => setUploadModalOpen(true)}>{t('Upload Documents')}</Button>
        </div>
      }
    >
      <UploadDocumentsModal
        open={uploadModalOpen}
        onOpenChange={setUploadModalOpen}
        onChange={refetchDocuments}
      />
      <EditDocumentModal
        documentId={editDocumentId}
        onDone={closeEditDocument}
        onChange={onDocumentChange}
      />
      <ItemDiscussionsDialog
        target={discussionTarget}
        onClose={closeDiscussions}
        onChange={onDocumentChange}
      />
      {fetching ? (
        <AccounterBarSpinner className="self-center" />
      ) : (
        <DocumentsDataTable table={table} />
      )}
    </PageLayout>
  );
};
