import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useSearchParams } from 'react-router';
import { useQuery } from 'urql';
import { extractInstruction } from '@atlaskit/pragmatic-drag-and-drop-hitbox/tree-item';
import { monitorForElements } from '@atlaskit/pragmatic-drag-and-drop/element/adapter';
import { FiltersContext } from '@/providers/index.js';
import {
  AllDynamicReportsDocument,
  DynamicReportDocument,
  DynamicReportTemplateDocument,
  type AccountantStatus,
  type AllDynamicReportsQuery,
  type DynamicReportTemplateQuery,
} from '../../../gql/graphql.js';
import type { TimelessDateString } from '../../../helpers/dates.js';
import { useCaptureDynamicReportBaseline } from '../../../hooks/use-capture-dynamic-report-baseline.js';
import { useGetAdminBusinesses } from '../../../hooks/use-get-admin-businesses.js';
import { useGetSortCodes } from '../../../hooks/use-get-sort-codes.js';
import { useUnsavedChangesGuard } from '../../../hooks/use-unsaved-changes-guard.js';
import { useUpdateDynamicReportTemplateName } from '../../../hooks/use-update-dynamic-report-template-name.js';
import { useUpdateDynamicReportTemplate } from '../../../hooks/use-update-dynamic-report-template.js';
import { t } from '../../../i18n/index.js';
import { UserContext } from '../../../providers/user-provider.js';
import { ChangePeriodDialog, type ChangePeriodDialogRef } from './dialogs/change-period-dialog.js';
import {
  DeleteBranchConfirmation,
  type DeleteBranchConfirmationRef,
} from './dialogs/delete-branch-confirmation.js';
import {
  DeleteTemplateConfirmation,
  type DeleteTemplateConfirmationRef,
} from './dialogs/delete-template-confirmation.js';
import { DirtyTemplateSwitchConfirmation } from './dialogs/dirty-template-switch-confirmation.js';
import { DiscardApprovalsConfirmation } from './dialogs/discard-approvals-confirmation.js';
import { NewBranchDialog, type NewBranchDialogRef } from './dialogs/new-branch-dialog.js';
import { OppositeSideDialog, type OppositeSideDialogRef } from './dialogs/opposite-side-dialog.js';
import { RenameBranchDialog, type RenameBranchDialogRef } from './dialogs/rename-branch-dialog.js';
import {
  RenameTemplateDialog,
  type RenameTemplateDialogRef,
} from './dialogs/rename-template-dialog.js';
import {
  SaveAsNewTemplateDialog,
  type SaveAsNewTemplateDialogRef,
} from './dialogs/save-as-new-template-dialog.js';
import { TemplateManager } from './dialogs/template-manager.js';
import { useApprovalLayer } from './hooks/use-approval-layer.js';
import { useBaselineDiff } from './hooks/use-baseline-diff.js';
import { useCommentsLayer } from './hooks/use-comments-layer.js';
import { useIrsCodesLayer, useSortCodesLayer } from './hooks/use-entity-code-layers.js';
import { LegacyBanner } from './legacy-banner.js';
import { ThreadSheet } from './thread-sheet.js';
import { Toolbar } from './toolbar.js';
import { TreePanel } from './tree-panel.js';
import { branchStatus, dropSavedOverrides } from './utils/approvals.js';
import { buildInitialBankTree } from './utils/bank-tree.js';
import { handleCrossTreeDrop, type DragPayload } from './utils/cross-tree-drop.js';
import { buildReportCsv } from './utils/csv.js';
import { isLegacyTemplateNodes, migrateLegacyTemplateNodes } from './utils/legacy-migration.js';
import { buildReportTree } from './utils/report-tree.js';
import { guardScopeChange as runGuardedScopeChange } from './utils/scope-guard.js';
import {
  clearPeriodOverride,
  selectTemplateParams,
  setPeriodParams,
  writeParam,
} from './utils/search-params.js';
import { splitBySign } from './utils/sign-split.js';
import { buildSnapshotInput } from './utils/snapshot.js';
import { serializeReportTree } from './utils/template-serialization.js';
import { isBuiltFrom, patchLeafValues, type TreeBuildInputs } from './utils/tree-sync.js';
import {
  buildNodeStats,
  type CustomData,
  type FlatNode,
  type Owner,
  type Template,
} from './utils/types.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query AllDynamicReports {
    allDynamicReports {
      id
      name
      isLocked
      updated
      fromDate
      toDate
    }
  }
`;

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query DynamicReport($filters: BusinessTransactionsFilter) {
    businessTransactionsSumFromLedgerRecords(filters: $filters) {
      __typename
      ... on BusinessTransactionsSumFromLedgerRecordsSuccessfulResult {
        businessTransactionsSum {
          business {
            id
            __typename
            name
            irsCode
            sortCode {
              id
              key
              name
            }
          }
          credit {
            formatted
            raw
          }
          debit {
            formatted
            raw
          }
          total {
            formatted
            raw
          }
          ledgerFingerprint
        }
      }
      ... on CommonError {
        __typename
      }
    }
  }
`;

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query DynamicReportTemplate($name: String!) {
    dynamicReport(name: $name) {
      id
      name
      isLocked
      updated
      fromDate
      toDate
      snapshots {
        id
        createdAt
        fromDate
        toDate
        scopeOwnerId
      }
      template {
        id
        parent
        text
        droppable
        data {
          nodeType
          isOpen
          hebrewText
          sortCode
          oppositeSide {
            side
            branchId
          }
        }
      }
    }
  }
`;

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query DynamicReportSnapshot($id: UUID!) {
    dynamicReportSnapshot(id: $id) {
      id
      createdAt
      fromDate
      toDate
      scopeOwnerId
      tree {
        id
        parent
        text
        droppable
        data {
          nodeType
          isOpen
          hebrewText
          sortCode
          oppositeSide {
            side
            branchId
          }
        }
      }
      values {
        entityId
        value
        fingerprint
      }
      approvals {
        entityId
        status
        setAt
        setBy
        isSystem
      }
    }
  }
`;

// Comment threads come through their own query, never as a field of DynamicReportTemplate:
// refetching that one rebuilds both trees (Effect 1) and would wipe unsaved drags and renames.
// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query DynamicReportThreads($templateName: String!) {
    dynamicReportThreads(templateName: $templateName) {
      id
      nodeId
      nodeKind
      nodeLabel
      createdAt
      resolvedAt
      resolvedBy
      messages {
        id
        content
        createdAt
        editedAt
        deletedAt
        author
        isMine
        fromDate
        toDate
        scopeOwnerId
      }
    }
  }
`;

type AllDynamicReportsTemplate = AllDynamicReportsQuery['allDynamicReports'][number];

export type DynamicReportFiltersType = {
  fromDate?: TimelessDateString | null;
  toDate?: TimelessDateString | null;
  ownerIds?: string[] | null;
  isShowZeroedAccounts?: boolean | null;
  templateName?: string | null;
};

function toTemplate(t: AllDynamicReportsTemplate): Template {
  return {
    id: t.id,
    name: t.name,
    lastUpdated: new Date(t.updated),
    isLocked: t.isLocked,
    fromDate: t.fromDate,
    toDate: t.toDate,
  };
}

const currentYear = new Date().getFullYear();
const DEFAULT_FROM = `${currentYear}-01-01`;
const DEFAULT_TO = new Date().toISOString().slice(0, 10);

export function DynamicReport() {
  const { userContext } = useContext(UserContext);
  const adminBusinessId = userContext?.context.adminBusinessId ?? '';
  const { setFiltersContext } = useContext(FiltersContext);

  // Filters — persisted in URL search params
  const [searchParams, setSearchParams] = useSearchParams();

  const urlFromDate = searchParams.get('from');
  const urlToDate = searchParams.get('to');
  const selectedOwner = searchParams.get('owner') ?? adminBusinessId;
  const showZeroed = searchParams.get('zeroed') === '1';
  const reviewOnly = searchParams.get('review') === '1';
  const showSortCodes = searchParams.get('sortcodes') === '1';
  const showIrsCodes = searchParams.get('irs') === '1';
  const selectedTemplateName = searchParams.get('template');
  const selectedBaselineId = searchParams.get('baseline');

  // The one way this screen writes to the URL. react-router hands the updater a copy of *this*
  // render's params and navigates straight away, so two calls in one tick both start from the same
  // snapshot and the second silently discards the first — every handler below therefore makes all
  // of its changes inside a single call.
  const updateSearchParams = useCallback(
    (mutate: (params: URLSearchParams) => void) =>
      setSearchParams(
        p => {
          mutate(p);
          return p;
        },
        { replace: true },
      ),
    [setSearchParams],
  );

  const setFromDate = useCallback(
    (v: string) => updateSearchParams(p => writeParam(p, 'from', v)),
    [updateSearchParams],
  );
  const setToDate = useCallback(
    (v?: string) => updateSearchParams(p => writeParam(p, 'to', v)),
    [updateSearchParams],
  );
  const setSelectedOwner = useCallback(
    (v: string) => updateSearchParams(p => p.set('owner', v)),
    [updateSearchParams],
  );
  const setShowZeroed = useCallback(
    (v: boolean) => updateSearchParams(p => p.set('zeroed', v ? '1' : '0')),
    [updateSearchParams],
  );
  const setShowSortCodes = useCallback(
    (v: boolean) => updateSearchParams(p => writeParam(p, 'sortcodes', v ? '1' : null)),
    [updateSearchParams],
  );
  const setShowIrsCodes = useCallback(
    (v: boolean) => updateSearchParams(p => writeParam(p, 'irs', v ? '1' : null)),
    [updateSearchParams],
  );
  const setReviewOnly = useCallback(
    (v: boolean) => updateSearchParams(p => writeParam(p, 'review', v ? '1' : null)),
    [updateSearchParams],
  );
  const setSelectedTemplateName = useCallback(
    (v: string | null) => updateSearchParams(p => writeParam(p, 'template', v)),
    [updateSearchParams],
  );

  const setSelectedBaselineId = useCallback(
    (v: string | null) => updateSearchParams(p => writeParam(p, 'baseline', v)),
    [updateSearchParams],
  );

  // UI state
  const [editMode, setEditMode] = useState(false);
  const [isDirty, setIsDirty] = useState(false);
  // Leaf statuses the user has chosen but not saved, keyed by entity id. They are an unsaved edit
  // like a structural one, but kept apart so a save can tell the two kinds of change apart.
  const [approvalOverrides, setApprovalOverrides] = useState<ReadonlyMap<string, AccountantStatus>>(
    () => new Map(),
  );
  const hasStagedApprovals = approvalOverrides.size > 0;
  const hasUnsavedChanges = isDirty || hasStagedApprovals;
  // Leaving the page, reloading it or closing the tab would drop them: ask first. Period, owner and
  // baseline changes stay on the page and ask through guardScopeChange below
  useUnsavedChangesGuard(
    hasUnsavedChanges,
    t('You have unsaved changes in the dynamic report. Discard them and leave?'),
  );
  // A period, owner or baseline change waiting on the discard prompt. Wrapped in an object because
  // useState would call a bare function as an updater.
  const [pendingScopeChange, setPendingScopeChange] = useState<{ apply: () => void } | null>(null);

  // Staged statuses belong to the scope they were chosen under, so a scope change asks before
  // discarding them (spec R13). Structural edits are kept either way.
  const guardScopeChange = useCallback(
    (apply: () => void) =>
      runGuardedScopeChange({
        hasStaged: hasStagedApprovals,
        open: pending => setPendingScopeChange({ apply: pending }),
        apply,
      }),
    [hasStagedApprovals],
  );

  const handleDiscardApprovalsConfirm = useCallback(() => {
    const pending = pendingScopeChange;
    setPendingScopeChange(null);
    if (!pending) return;
    setApprovalOverrides(new Map());
    pending.apply();
  }, [pendingScopeChange]);

  // The date pickers keep their own input state and only resync when their value prop changes,
  // which a cancelled change never does. Remounting them puts the period on screen back.
  const [datePickersKey, setDatePickersKey] = useState(0);
  const handleDiscardApprovalsCancel = useCallback(() => {
    setPendingScopeChange(null);
    setDatePickersKey(key => key + 1);
  }, []);

  const handleOwnerChange = useCallback(
    (ownerId: string) => {
      // Re-picking the owner on screen changes nothing, so there is nothing to discard.
      if (ownerId === selectedOwner) return;
      guardScopeChange(() => setSelectedOwner(ownerId));
    },
    [guardScopeChange, selectedOwner, setSelectedOwner],
  );
  const [showLegacyBanner, setShowLegacyBanner] = useState(false);
  const [collapsedPanel, setCollapsedPanel] = useState<'bank' | 'report' | null>(null);

  const handleToggleCollapse = useCallback((panel: 'bank' | 'report') => {
    setCollapsedPanel(prev => (prev === panel ? null : panel));
  }, []);

  // Template state
  const [currentTemplate, setCurrentTemplate] = useState<Template | null>(null);
  const [templateManagerOpen, setTemplateManagerOpen] = useState(false);
  const [pendingTemplate, setPendingTemplate] = useState<Template | null>(null);
  const [templateSwitchDialogOpen, setTemplateSwitchDialogOpen] = useState(false);

  // Tree state
  const [bankTree, setBankTree] = useState<FlatNode<CustomData>[]>([]);
  const [reportTree, setReportTree] = useState<FlatNode<CustomData>[]>([]);
  // The report as it is presented: accounts whose balance is on the other side of their branch's
  // rule are shown and summed under that rule's branch (see splitBySign). Every layer reads this
  // one; saves, drags and edits work on `reportTree`, where each account stays where it was placed.
  const shownReportTree = useMemo(() => splitBySign(reportTree), [reportTree]);

  // Dialogs
  const renameBranchDialogRef = useRef<RenameBranchDialogRef>(null);
  const deleteBranchConfirmationRef = useRef<DeleteBranchConfirmationRef>(null);
  const newBranchDialogRef = useRef<NewBranchDialogRef>(null);
  const oppositeSideDialogRef = useRef<OppositeSideDialogRef>(null);

  const saveAsNewTemplateDialogRef = useRef<SaveAsNewTemplateDialogRef>(null);
  const renameTemplateDialogRef = useRef<RenameTemplateDialogRef>(null);
  const deleteTemplateConfirmationRef = useRef<DeleteTemplateConfirmationRef>(null);
  const changePeriodDialogRef = useRef<ChangePeriodDialogRef>(null);

  // ── GQL mutations ────────────────────────────────────────────────────────────

  const { updateDynamicReportTemplate } = useUpdateDynamicReportTemplate();
  const { updateDynamicReportTemplateName } = useUpdateDynamicReportTemplateName();
  const { captureDynamicReportBaseline } = useCaptureDynamicReportBaseline();

  // ── GQL queries ──────────────────────────────────────────────────────────────

  const { sortCodes } = useGetSortCodes({ ownerId: userContext?.context.adminBusinessId });

  // Owner options are the businesses the user may report on, not every financial
  // entity — and a single one is not a choice, so the picker is then read-only.
  const { adminBusinesses, soleAdminBusinessId } = useGetAdminBusinesses();
  // The owner the figures are queried for. Kept here because both the sums query and the baseline
  // comparison need it.
  const scopeOwnerId = soleAdminBusinessId ?? selectedOwner;
  const owners = useMemo<Owner[]>(
    () => adminBusinesses.map(business => ({ id: business.id, name: business.name })),
    [adminBusinesses],
  );

  const [{ data: allTemplatesData }, refetchAllTemplates] = useQuery({
    query: AllDynamicReportsDocument,
  });

  // Template nodes query — paused until a template is selected
  const [{ data: templateNodesData, fetching: templateNodesFetching }, refetchTemplateNodes] =
    useQuery<DynamicReportTemplateQuery>({
      query: DynamicReportTemplateDocument,
      variables: { name: selectedTemplateName ?? '' },
      pause: !selectedTemplateName,
    });

  // ── Period ────────────────────────────────────────────────────────────────
  // A draft owns the period it was built for, so the pickers are read-only while one is loaded.
  // Explicit ?from=/?to= still win: annual-audit step 05 deep-links the same locked template at two
  // different ranges (Balance Sheet and P&L), and those links must keep working.
  const draftFromDate = templateNodesData?.dynamicReport?.fromDate ?? null;
  const draftToDate = templateNodesData?.dynamicReport?.toDate ?? null;

  // A draft saved before periods were recorded has none of its own. There is nothing to protect
  // and nothing to restore, so the pickers stay editable and the period on screen is the user's
  // until they save — which is what gives such a draft its period and its first baseline.
  const hasDraftPeriod = !!draftFromDate && !!draftToDate;

  // A draft locked by an audit sign-off can gain a baseline but never a period of its own, since
  // that would be a write to the template. The period its newest baseline was captured for is the
  // next best default — without it, revisiting lands on the calendar year and the only thing the
  // diff has to say is that the periods do not match.
  const latestSnapshot = templateNodesData?.dynamicReport?.snapshots?.[0] ?? null;

  const fromDate = urlFromDate ?? draftFromDate ?? latestSnapshot?.fromDate ?? DEFAULT_FROM;
  const toDate = urlToDate ?? draftToDate ?? latestSnapshot?.toDate ?? DEFAULT_TO;

  const isPeriodOverridden =
    hasDraftPeriod &&
    ((!!urlFromDate && urlFromDate !== draftFromDate) ||
      (!!urlToDate && urlToDate !== draftToDate));

  const restoreDraftPeriod = useCallback(
    () => guardScopeChange(() => updateSearchParams(clearPeriodOverride)),
    [guardScopeChange, updateSearchParams],
  );

  // The scope every figure on screen is computed over. An expanded leaf's ledger records use it too,
  // so they add up to the leaf's figure.
  const ledgerFilter = useMemo(
    () => ({
      fromDate: fromDate as TimelessDateString,
      toDate: toDate as TimelessDateString,
      ownerIds: [scopeOwnerId],
    }),
    [fromDate, toDate, scopeOwnerId],
  );

  const [{ data: businessSumsData, fetching: businessSumsFetching }, refetchBusinessSums] =
    useQuery({
      query: DynamicReportDocument,
      variables: { filters: ledgerFilter },
    });

  // Derive business sums array
  const businessSums = useMemo(() => {
    const result = businessSumsData?.businessTransactionsSumFromLedgerRecords;
    if (result?.__typename === 'BusinessTransactionsSumFromLedgerRecordsSuccessfulResult') {
      return result.businessTransactionsSum;
    }
    return [];
  }, [businessSumsData]);

  // ── Baseline ──────────────────────────────────────────────────────────────
  const {
    snapshots,
    latestBaselineId,
    activeBaselineId,
    baselineSnapshot,
    snapshotFetching,
    isBaselineComparable,
    baseline,
    reportDiff,
    newEntityIds,
  } = useBaselineDiff({
    templateNodesData,
    fromDate,
    toDate,
    scopeOwnerId,
    selectedBaselineId,
    reportTree: shownReportTree,
    businessSums,
  });

  // Picking the newest entry clears the param rather than pinning its id. An absent param already
  // means "whatever the latest snapshot is", so this is what keeps "Last save" tracking the newest
  // baseline across future saves instead of freezing on the snapshot that happened to be newest
  // when it was chosen.
  const handleBaselineChange = useCallback(
    (id: string) => {
      if (id === activeBaselineId) return;
      guardScopeChange(() => setSelectedBaselineId(id === latestBaselineId ? null : id));
    },
    [guardScopeChange, activeBaselineId, latestBaselineId, setSelectedBaselineId],
  );

  // ── Approvals ─────────────────────────────────────────────────────────────
  const {
    effectiveStatuses,
    approvalStats,
    approvalSummary,
    reviewVisibility,
    isApprovalDataLoading,
    approvalsDisabledReason,
    handleLeafApprovalChange,
    handleBranchApprovalChange,
    resolveSaveApprovals,
  } = useApprovalLayer({
    reportTree: shownReportTree,
    approvalOverrides,
    setApprovalOverrides,
    baseline,
    baselineSnapshot,
    latestBaselineId,
    activeBaselineId,
    snapshotFetching,
    fromDate,
    toDate,
    scopeOwnerId,
    hasTemplate: !!currentTemplate,
    reviewOnly,
    templateNodesFetching,
    businessSumsFetching,
    loadedTemplateName: templateNodesData?.dynamicReport?.name,
    selectedTemplateName,
    hasBusinessSums: !!businessSumsData,
  });

  // ── Comments ──────────────────────────────────────────────────────────────
  // Live writes on the saved template: never part of the dirty flag, staged statuses or the scope
  // guard, and not gated by the Edit switch, the lock or a pinned baseline.
  const comments = useCommentsLayer({
    templateName: currentTemplate?.name ?? null,
    reportTree: shownReportTree,
    ghosts: reportDiff?.ghosts,
    fromDate,
    toDate,
    scopeOwnerId,
    owners,
    reviewVisibility,
  });

  // ── Sort codes and IRS codes ──────────────────────────────────────────────
  // Hidden by default. A changed code is written to the entity straight away, like a comment: it is
  // not part of the template, so it never makes the draft dirty. A sort code change fetches the
  // figures again, since the bank tree is grouped by sort code.
  const refreshFigures = useCallback(
    () => refetchBusinessSums({ requestPolicy: 'network-only' }),
    [refetchBusinessSums],
  );
  const sortCodesLayer = useSortCodesLayer({
    enabled: showSortCodes,
    businessSums,
    ownerId: scopeOwnerId,
    sortCodes,
    onSaved: refreshFigures,
  });
  const irsCodes = useIrsCodesLayer({
    enabled: showIrsCodes,
    businessSums,
    ownerId: scopeOwnerId,
  });

  // Derive template list for TemplateManager
  const templates = useMemo<Template[]>(
    () => (allTemplatesData?.allDynamicReports ?? []).map(toTemplate),
    [allTemplatesData],
  );

  // Restore currentTemplate from URL param when templates are loaded
  useEffect(() => {
    if (!selectedTemplateName || !templates.length) return;
    if (currentTemplate?.name === selectedTemplateName) return;
    const found = templates.find(t => t.name === selectedTemplateName);
    if (found) {
      // Back/forward or an edited ?template= switches template without going through
      // applyTemplate, so staged statuses must be dropped here too or they would be saved onto the
      // newly loaded template. A rename keeps the id, and its statuses with it.
      if (found.id !== currentTemplate?.id) setApprovalOverrides(new Map());
      setCurrentTemplate(found);
      setShowLegacyBanner(found.isLegacy ?? false);
      if (found.isLocked) setEditMode(false);
    }
  }, [selectedTemplateName, templates, currentTemplate]);

  // ── Refs for reading latest values inside effects without adding them as deps ──
  // Updated via useLayoutEffect (runs before useEffect) so effects always see current values.

  const businessSumsRef = useRef(businessSums);
  const sortCodesRef = useRef(sortCodes);
  const showZeroedRef = useRef(showZeroed);
  const reportTreeRef = useRef(reportTree);

  useLayoutEffect(() => {
    businessSumsRef.current = businessSums;
    sortCodesRef.current = sortCodes;
    showZeroedRef.current = showZeroed;
    reportTreeRef.current = reportTree;
  });

  // Coordinates the two tree effects — see utils/tree-sync.ts for why this records the inputs
  // Effect 1 built from rather than counting how often it ran.
  const treeBuiltFromRef = useRef<TreeBuildInputs | null>(null);

  // ── Effect 1: Full tree rebuild on template/sort-code load ────────────────
  // Only fires when the template or sort-code data changes — NOT on filter
  // changes — so user structural edits (drags, renames, branches) are preserved.

  useEffect(() => {
    const rawNodes = templateNodesData?.dynamicReport?.template ?? [];
    const bSums = businessSumsRef.current;
    const sCodes = sortCodesRef.current;
    const zeroed = showZeroedRef.current;

    let nextReportTree: FlatNode<CustomData>[];
    let placedEntityIds: Set<string>;

    if (rawNodes.length > 0) {
      if (isLegacyTemplateNodes(rawNodes as Parameters<typeof isLegacyTemplateNodes>[0])) {
        const migrated = migrateLegacyTemplateNodes(
          rawNodes as Parameters<typeof migrateLegacyTemplateNodes>[0],
          bSums,
        );
        nextReportTree = migrated;
        placedEntityIds = new Set(migrated.filter(n => !n.droppable).map(n => n.id));
      } else {
        const result = buildReportTree(rawNodes as Parameters<typeof buildReportTree>[0], bSums);
        nextReportTree = result.reportTree;
        placedEntityIds = result.placedEntityIds;
      }
    } else {
      nextReportTree = [];
      placedEntityIds = new Set();
    }

    const nextBankTree = buildInitialBankTree(sCodes, bSums, placedEntityIds, zeroed);

    // Effect 2 stands down only for the inputs this rebuild actually used.
    treeBuiltFromRef.current = { businessSums: bSums, showZeroed: zeroed };

    setBankTree(nextBankTree);
    setReportTree(nextReportTree);
  }, [templateNodesData, sortCodes]);

  // ── Effect 2: Value-only patch on filter change ───────────────────────────
  // Fires when businessSums or showZeroed changes. Preserves tree structure
  // by only updating leaf values, names and fingerprints. Stands down when
  // Effect 1 has already rebuilt from these same inputs — see utils/tree-sync.ts.

  useEffect(() => {
    const inputs = { businessSums, showZeroed };
    if (isBuiltFrom(treeBuiltFromRef.current, inputs)) {
      // Effect 1 just rebuilt from these very figures; its trees are authoritative.
      return;
    }
    treeBuiltFromRef.current = inputs;

    const currentReportTree = reportTreeRef.current;

    // Patch values, names and fingerprints on report-tree leaf nodes, preserving all structure.
    const nextReportTree = patchLeafValues(currentReportTree, businessSums);

    // Placed entity IDs haven't changed (structure is preserved)
    const placedEntityIds = new Set(currentReportTree.filter(n => !n.droppable).map(n => n.id));

    // Rebuild bank tree so new/removed entities and zeroed filter are respected
    const nextBankTree = buildInitialBankTree(
      sortCodesRef.current,
      businessSums,
      placedEntityIds,
      showZeroed,
    );

    setReportTree(nextReportTree);
    setBankTree(nextBankTree);
  }, [businessSums, showZeroed]);

  // ── DnD monitor ───────────────────────────────────────────────────────────

  useEffect(() => {
    return monitorForElements({
      onDrop({ source, location }) {
        const payload = source.data as DragPayload;
        const target = location.current.dropTargets[0];
        if (!target || target.data.ignoreDrop) return;
        const targetNodeId = target.data.nodeId as string;
        const targetTreeId = target.data.treeId as 'bank' | 'report';
        const instruction = extractInstruction(target.data);

        const { nextBankTree, nextReportTree } = handleCrossTreeDrop(
          bankTree,
          reportTree,
          payload,
          targetNodeId,
          targetTreeId,
          instruction,
        );
        setBankTree(nextBankTree);
        setReportTree(nextReportTree);
        setIsDirty(true);
      },
    });
  }, [bankTree, reportTree]);

  // ── Tree callbacks ────────────────────────────────────────────────────────

  const handleToggleBankExpand = useCallback((nodeId: string) => {
    setBankTree(prev =>
      prev.map(n => (n.id === nodeId ? { ...n, data: { ...n.data, isOpen: !n.data.isOpen } } : n)),
    );
  }, []);

  const handleToggleReportExpand = useCallback((nodeId: string) => {
    setReportTree(prev =>
      prev.map(n => (n.id === nodeId ? { ...n, data: { ...n.data, isOpen: !n.data.isOpen } } : n)),
    );
  }, []);

  // A branch the reveal alone holds open still collapses on click, which ends the reveal.
  const { toggleExpand: toggleRevealedExpand } = comments;
  const handleToggleRevealedExpand = useCallback(
    (nodeId: string) => toggleRevealedExpand(nodeId, handleToggleReportExpand),
    [toggleRevealedExpand, handleToggleReportExpand],
  );

  const handleRenameBranch = useCallback((nodeId: string, currentName: string) => {
    renameBranchDialogRef.current?.renameBranch(nodeId, currentName);
  }, []);

  const handleEditOppositeSide = useCallback((nodeId: string) => {
    oppositeSideDialogRef.current?.editOppositeSide(nodeId);
  }, []);

  const handleDeleteBranch = useCallback((nodeId: string) => {
    deleteBranchConfirmationRef.current?.deleteBranch(nodeId);
  }, []);

  const handleAddBranch = useCallback((target: 'bank' | 'report'): void => {
    newBranchDialogRef.current?.addBranch(target);
  }, []);

  // Save as new and Duplicate load a different template whose first snapshot carries no statuses
  // (spec R14), so a successful save discards the staged ones along with the dirty flag.
  const setIsDirtyAfterSaveAsNew = useCallback((dirty: boolean) => {
    setIsDirty(dirty);
    if (!dirty) setApprovalOverrides(new Map());
  }, []);

  // Deleting the loaded template leaves no template for staged statuses to be saved with, so they
  // go with it instead of lingering as an unsaved change.
  const setCurrentTemplateAfterDelete = useCallback((template: Template | null) => {
    setCurrentTemplate(template);
    if (!template) setApprovalOverrides(new Map());
  }, []);

  const handleSaveAsNew = useCallback(() => {
    saveAsNewTemplateDialogRef.current?.saveAsNew();
  }, []);

  const handleDuplicateTemplate = useCallback((template: Template) => {
    saveAsNewTemplateDialogRef.current?.duplicateTemplate(template);
  }, []);

  const handleRenameTemplate = useCallback(() => {
    renameTemplateDialogRef.current?.renameTemplate();
  }, []);

  const handleDeleteTemplate = useCallback((template: Template) => {
    deleteTemplateConfirmationRef.current?.deleteTemplate(template);
  }, []);

  // ── Template handlers ─────────────────────────────────────────────────────

  const applyTemplate = useCallback(
    (template: Template) => {
      setCurrentTemplate(template);
      setShowLegacyBanner(template.isLegacy ?? false);
      setIsDirty(false);
      // Staged statuses belong to the template they were chosen on.
      setApprovalOverrides(new Map());
      // The name and the previous draft's period go in one call: a second setSearchParams here
      // would recompute from the pre-update snapshot and drop ?template=, leaving the template
      // query paused and the draft never loaded.
      updateSearchParams(p =>
        selectTemplateParams(p, template.name, {
          hasOwnPeriod: !!template.fromDate && !!template.toDate,
        }),
      );
      if (template.isLocked) {
        setEditMode(false);
      }
    },
    [updateSearchParams],
  );

  const handleLoadTemplate = useCallback(
    (template: Template) => {
      if (hasUnsavedChanges) {
        setPendingTemplate(template);
        setTemplateSwitchDialogOpen(true);
      } else {
        applyTemplate(template);
      }
    },
    [hasUnsavedChanges, applyTemplate],
  );

  // The baseline a later visit diffs against: the figures currently on screen, for the period they
  // were computed over. It carries no statuses: Save as new and Duplicate start a template with no
  // reviewed history (spec R14). Resave and Capture add theirs through resolveSaveApprovals.
  const snapshotInput = useMemo(
    () =>
      buildSnapshotInput({
        businessSums,
        fromDate: fromDate as TimelessDateString,
        toDate: toDate as TimelessDateString,
        scopeOwnerId,
      }),
    [businessSums, fromDate, toDate, scopeOwnerId],
  );

  const handleResave = useCallback(async () => {
    if (!currentTemplate) return;
    // The overrides this save sends; anything staged while it is in flight must survive it.
    const savedOverrides = approvalOverrides;
    const approvals = await resolveSaveApprovals();
    if (!approvals) return;
    const serialized = serializeReportTree(reportTree);
    const result = await updateDynamicReportTemplate({
      name: currentTemplate.name,
      template: serialized,
      snapshot: { ...snapshotInput, approvals },
    });
    if (result) {
      setIsDirty(false);
      // The statuses are in the new snapshot now, which the refetch below brings back as the
      // baseline. On failure they stay staged, to retry.
      setApprovalOverrides(current => dropSavedOverrides(current, savedOverrides));
      setShowLegacyBanner(false);
      // The save just became the newest baseline. Releasing any pin means the user is comparing
      // against what they just saved rather than against something older with nothing on screen
      // saying so.
      setSelectedBaselineId(null);
      // The client installs no urql cache, so a mutation invalidates nothing — without this the
      // baseline just written stays invisible until a reload.
      refetchTemplateNodes({ requestPolicy: 'network-only' });
    }
  }, [
    currentTemplate,
    approvalOverrides,
    reportTree,
    resolveSaveApprovals,
    updateDynamicReportTemplate,
    snapshotInput,
    setSelectedBaselineId,
    refetchTemplateNodes,
  ]);

  // Save review writes a snapshot only — the staged statuses stamped onto the report as it stands —
  // and never the template row. So a locked draft stays locked (and can still capture its first
  // baseline, since it cannot be resaved), and an unlocked draft's own period doesn't move when a
  // deep-linked period is being reviewed. The toolbar offers it on an unlocked draft only while
  // staged statuses are the only unsaved change; structural edits go through Resave.
  // Guards the whole Save review, including the statuses lookup that runs before the mutation:
  // a second click in that window would otherwise write a second snapshot. The ref blocks clicks
  // within one render; the state disables the controls.
  const saveReviewInFlight = useRef(false);
  const [isSavingReview, setIsSavingReview] = useState(false);
  const handleSaveReview = useCallback(async () => {
    if (!currentTemplate || saveReviewInFlight.current) return;
    saveReviewInFlight.current = true;
    setIsSavingReview(true);
    try {
      const savedOverrides = approvalOverrides;
      const approvals = await resolveSaveApprovals();
      if (!approvals) return;
      const result = await captureDynamicReportBaseline({
        name: currentTemplate.name,
        tree: serializeReportTree(reportTree),
        snapshot: { ...snapshotInput, approvals },
      });
      if (result) {
        setApprovalOverrides(current => dropSavedOverrides(current, savedOverrides));
        setSelectedBaselineId(null);
        refetchTemplateNodes({ requestPolicy: 'network-only' });
      }
    } finally {
      saveReviewInFlight.current = false;
      setIsSavingReview(false);
    }
  }, [
    currentTemplate,
    approvalOverrides,
    reportTree,
    resolveSaveApprovals,
    snapshotInput,
    captureDynamicReportBaseline,
    setSelectedBaselineId,
    refetchTemplateNodes,
  ]);

  const handleChangePeriod = useCallback(() => {
    changePeriodDialogRef.current?.changePeriod(fromDate, toDate);
  }, [fromDate, toDate]);

  const handlePeriodConfirmed = useCallback(
    (nextFrom: string, nextTo: string) => {
      if (nextFrom === fromDate && nextTo === toDate) return;
      guardScopeChange(() => {
        // Both dates in one call — separate setFromDate/setToDate calls would keep only `to`.
        updateSearchParams(p => setPeriodParams(p, nextFrom, nextTo));
        // The period is part of the draft, so changing it is an unsaved edit like any other.
        setIsDirty(true);
      });
    },
    [guardScopeChange, updateSearchParams, fromDate, toDate],
  );

  // The pickers are live only for a draft that has no period of its own, where the period the user
  // picks is what the next save will record — so it counts as an unsaved edit, same as the dialog.
  const handleFromDateChange = useCallback(
    (next: string) => {
      if (next === fromDate) return;
      guardScopeChange(() => {
        setFromDate(next);
        if (currentTemplate) setIsDirty(true);
      });
    },
    [guardScopeChange, fromDate, setFromDate, currentTemplate],
  );

  const handleToDateChange = useCallback(
    (next: string) => {
      if (next === toDate) return;
      guardScopeChange(() => {
        setToDate(next);
        if (currentTemplate) setIsDirty(true);
      });
    },
    [guardScopeChange, toDate, setToDate, currentTemplate],
  );

  const handleRenameInManager = useCallback(
    async (template: Template, newName: string) => {
      const result = await updateDynamicReportTemplateName({
        name: template.name,
        newName,
      });
      if (result && template.id === currentTemplate?.id) {
        setCurrentTemplate(prev => (prev ? { ...prev, id: result.id, name: result.name } : null));
        setSelectedTemplateName(result.name);
      }
      if (result) {
        refetchAllTemplates({ requestPolicy: 'network-only' });
      }
    },
    [
      currentTemplate,
      updateDynamicReportTemplateName,
      setSelectedTemplateName,
      refetchAllTemplates,
    ],
  );

  const handleDownloadCSV = useCallback(() => {
    // The export walks the whole report as shown, so the Needs review filter doesn't narrow it.
    const csv = buildReportCsv(
      shownReportTree,
      buildNodeStats(shownReportTree),
      nodeId => effectiveStatuses.get(nodeId)?.status,
      branchId => branchStatus(approvalStats.get(branchId)),
    );
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `dynamic-report-${fromDate}-${toDate}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }, [shownReportTree, effectiveStatuses, approvalStats, fromDate, toDate]);

  useEffect(() => {
    setFiltersContext(null);
  }, [setFiltersContext]);

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <div className="flex flex-col flex-1 min-h-96 bg-background">
      <Toolbar
        fromDate={fromDate}
        toDate={toDate}
        onFromDateChange={handleFromDateChange}
        onToDateChange={handleToDateChange}
        datePickersKey={datePickersKey}
        owners={owners}
        selectedOwner={soleAdminBusinessId ?? selectedOwner}
        onOwnerChange={handleOwnerChange}
        ownerDisabled={!!soleAdminBusinessId}
        showZeroed={showZeroed}
        onShowZeroedChange={setShowZeroed}
        showSortCodes={showSortCodes}
        onShowSortCodesChange={setShowSortCodes}
        showIrsCodes={showIrsCodes}
        onShowIrsCodesChange={setShowIrsCodes}
        reviewOnly={reviewOnly}
        onReviewOnlyChange={setReviewOnly}
        editMode={editMode}
        onEditModeChange={setEditMode}
        isDirty={isDirty}
        hasStagedApprovals={hasStagedApprovals}
        currentTemplate={currentTemplate}
        onSelectTemplate={() => setTemplateManagerOpen(true)}
        onSaveAsNew={handleSaveAsNew}
        onResave={handleResave}
        onSaveReview={handleSaveReview}
        isSavingReview={isSavingReview}
        onRename={handleRenameTemplate}
        onDuplicate={() => currentTemplate && handleDuplicateTemplate(currentTemplate)}
        onDelete={() => currentTemplate && handleDeleteTemplate(currentTemplate)}
        onDownloadCSV={handleDownloadCSV}
        isLocked={currentTemplate?.isLocked ?? false}
        datesDisabled={hasDraftPeriod}
        onChangePeriod={handleChangePeriod}
        periodOverride={
          isPeriodOverridden && draftFromDate && draftToDate ? { draftFromDate, draftToDate } : null
        }
        onRestoreDraftPeriod={restoreDraftPeriod}
        snapshots={snapshots}
        activeBaselineId={activeBaselineId}
        latestBaselineId={latestBaselineId}
        // Until the statuses are final the counts would be stale, or all UNAPPROVED before the
        // baseline arrives, so the line waits for them.
        approvalSummary={isApprovalDataLoading ? null : approvalSummary}
        onBaselineChange={handleBaselineChange}
        discussions={{
          openCount: comments.openCount,
          disabledReason: comments.disabledReason,
          onOpen: comments.openDiscussions,
        }}
        diffSuspendedReason={
          snapshots.length === 0
            ? t('No baseline yet — save this draft to start tracking changes')
            : baselineSnapshot && !isBaselineComparable
              ? t('Baseline covers {from} to {to} — changes are hidden', {
                  from: baselineSnapshot.fromDate,
                  to: baselineSnapshot.toDate,
                })
              : null
        }
      />

      {showLegacyBanner && currentTemplate?.isLegacy && (
        <LegacyBanner onDismiss={() => setShowLegacyBanner(false)} />
      )}

      <div className="flex-1 p-4 overflow-hidden">
        <div className="flex gap-4 h-full">
          <TreePanel
            treeId="bank"
            title={t('Bank')}
            nodes={bankTree}
            editMode={editMode}
            emptyMessage={t('No entities remaining')}
            isCollapsed={collapsedPanel === 'bank'}
            onToggleCollapse={() => handleToggleCollapse('bank')}
            onAddBranch={() => handleAddBranch('bank')}
            onToggleExpand={handleToggleBankExpand}
            onRename={handleRenameBranch}
            onDelete={handleDeleteBranch}
            newEntityIds={newEntityIds}
            ledgerFilter={ledgerFilter}
            sortCodes={sortCodesLayer}
            irsCodes={irsCodes}
          />

          <TreePanel
            treeId="report"
            title={t('Report')}
            nodes={shownReportTree}
            editMode={editMode}
            emptyMessage={t('Drop entities here to build your report')}
            isCollapsed={collapsedPanel === 'report'}
            onToggleCollapse={() => handleToggleCollapse('report')}
            onAddBranch={() => handleAddBranch('report')}
            onToggleExpand={handleToggleRevealedExpand}
            onRename={handleRenameBranch}
            onDelete={handleDeleteBranch}
            onEditOppositeSide={handleEditOppositeSide}
            diff={reportDiff}
            leafStatuses={effectiveStatuses}
            approvalStats={approvalStats}
            onLeafApprovalChange={handleLeafApprovalChange}
            onBranchApprovalChange={handleBranchApprovalChange}
            approvalsDisabledReason={approvalsDisabledReason}
            rowComments={comments.rowComments}
            reviewVisibility={comments.visibility}
            lockedOpenIds={comments.lockedOpenIds}
            ledgerFilter={ledgerFilter}
            sortCodes={sortCodesLayer}
            irsCodes={irsCodes}
          />
        </div>
      </div>

      <ThreadSheet layer={comments} />

      <ChangePeriodDialog ref={changePeriodDialogRef} onConfirm={handlePeriodConfirmed} />

      {/* Template Manager Modal */}
      <TemplateManager
        open={templateManagerOpen}
        onOpenChange={setTemplateManagerOpen}
        templates={templates}
        onLoad={handleLoadTemplate}
        onRename={handleRenameInManager}
        onDuplicate={handleDuplicateTemplate}
        onDelete={handleDeleteTemplate}
      />

      <RenameBranchDialog
        ref={renameBranchDialogRef}
        setIsDirty={setIsDirty}
        setBankTree={setBankTree}
        setReportTree={setReportTree}
      />

      <DeleteBranchConfirmation
        ref={deleteBranchConfirmationRef}
        setIsDirty={setIsDirty}
        bankTree={bankTree}
        setBankTree={setBankTree}
        reportTree={reportTree}
        setReportTree={setReportTree}
      />

      <OppositeSideDialog
        ref={oppositeSideDialogRef}
        reportTree={reportTree}
        setReportTree={setReportTree}
        setIsDirty={setIsDirty}
      />

      <NewBranchDialog
        ref={newBranchDialogRef}
        setIsDirty={setIsDirty}
        setBankTree={setBankTree}
        setReportTree={setReportTree}
      />

      <DirtyTemplateSwitchConfirmation
        applyTemplate={applyTemplate}
        pendingTemplate={pendingTemplate}
        setPendingTemplate={setPendingTemplate}
        templateSwitchDialogOpen={templateSwitchDialogOpen}
        setTemplateSwitchDialogOpen={setTemplateSwitchDialogOpen}
      />

      <DiscardApprovalsConfirmation
        open={!!pendingScopeChange}
        onConfirm={handleDiscardApprovalsConfirm}
        onCancel={handleDiscardApprovalsCancel}
      />

      <SaveAsNewTemplateDialog
        ref={saveAsNewTemplateDialogRef}
        setSelectedTemplateName={setSelectedTemplateName}
        refetchAllTemplates={refetchAllTemplates}
        setIsDirty={setIsDirtyAfterSaveAsNew}
        setCurrentTemplate={setCurrentTemplate}
        reportTree={reportTree}
        snapshot={snapshotInput}
      />

      <RenameTemplateDialog
        ref={renameTemplateDialogRef}
        setSelectedTemplateName={setSelectedTemplateName}
        refetchAllTemplates={refetchAllTemplates}
        currentTemplate={currentTemplate}
        setCurrentTemplate={setCurrentTemplate}
      />

      <DeleteTemplateConfirmation
        ref={deleteTemplateConfirmationRef}
        setSelectedTemplateName={setSelectedTemplateName}
        refetchAllTemplates={refetchAllTemplates}
        currentTemplate={currentTemplate}
        setCurrentTemplate={setCurrentTemplateAfterDelete}
      />
    </div>
  );
}
