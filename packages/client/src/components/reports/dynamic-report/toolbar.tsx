import {
  ArrowUpDown,
  CalendarRange,
  ChevronDown,
  ClipboardCheck,
  Copy,
  Download,
  Edit2,
  FileText,
  Lock,
  MessageSquare,
  Save,
  Trash2,
} from 'lucide-react';
import { DatePickerInput } from '@/components/common/index.js';
import { Badge } from '@/components/ui/badge.js';
import { Button } from '@/components/ui/button.js';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu.js';
import { Label } from '@/components/ui/label.js';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select.js';
import { Switch } from '@/components/ui/switch.js';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip.js';
import type { TimelessDateString } from '@/helpers/index.js';
import { dateLocale, t, tc } from '../../../i18n/index.js';
import { formatApprovalProgress, type ApprovalSummary } from './utils/approvals.js';
import {
  formatLeafSort,
  parseLeafSort,
  type LeafSort,
  type LeafSortParam,
} from './utils/leaf-sort.js';
import { saveActions } from './utils/save-actions.js';
import { type Owner, type Template } from './utils/types.js';

interface ToolbarProps {
  fromDate: string;
  toDate: string;
  onFromDateChange: (date: string) => void;
  onToDateChange: (date: string) => void;
  /** Changing it remounts the date pickers, putting back a period whose change was cancelled. */
  datePickersKey?: number;
  owners: Owner[];
  selectedOwner: string;
  onOwnerChange: (ownerId: string) => void;
  /** True when there is a single owner to pick — the value is shown, not chosen. */
  ownerDisabled?: boolean;
  showZeroed: boolean;
  onShowZeroedChange: (show: boolean) => void;
  /** The sort codes layer: each row's sort code, in a column of its own. Off by default. */
  showSortCodes: boolean;
  onShowSortCodesChange: (show: boolean) => void;
  /** The IRS codes layer: each row's IRS code, in a column of its own. Off by default. */
  showIrsCodes: boolean;
  onShowIrsCodesChange: (show: boolean) => void;
  /** The Needs review filter (spec R20); offered only with a template loaded. */
  reviewOnly: boolean;
  onReviewOnlyChange: (reviewOnly: boolean) => void;
  /** How each branch's leaves are ordered on screen; null is the saved order. */
  leafSort: LeafSort | null;
  onLeafSortChange: (sort: LeafSort | null) => void;
  editMode: boolean;
  onEditModeChange: (edit: boolean) => void;
  /** Structural edits (tree, period) are unsaved. Staged statuses are reported separately. */
  isDirty: boolean;
  /** Leaf statuses have been chosen but not saved. */
  hasStagedApprovals: boolean;
  currentTemplate: Template | null;
  onSelectTemplate: () => void;
  onSaveAsNew: () => void;
  onResave: () => void;
  /** Writes a snapshot only (statuses included), never the template row. */
  onSaveReview: () => void;
  /** A Save review is in flight; its controls stay disabled so it can't be sent twice. */
  isSavingReview?: boolean;
  onRename: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onDownloadCSV: () => void;
  isLocked?: boolean;
  /** True while a draft is loaded: the draft owns its period, so the pickers are read-only. */
  datesDisabled?: boolean;
  onChangePeriod: () => void;
  /** Set when the URL overrides the draft's own period, e.g. an annual-audit deep link. */
  periodOverride?: { draftFromDate: string; draftToDate: string } | null;
  onRestoreDraftPeriod: () => void;
  /** Saved baselines, newest first. */
  snapshots: readonly { id: string; createdAt: Date | string; fromDate: string; toDate: string }[];
  activeBaselineId: string | null;
  /** The default baseline — the newest save for the period and owner on screen — labelled "Last save". */
  latestBaselineId: string | null;
  onBaselineChange: (id: string) => void;
  /** Report-wide status counts over the counted leaves, shown as a progress line with a template. */
  approvalSummary?: ApprovalSummary | null;
  /** Set when change tracking cannot be shown, explaining why. */
  diffSuspendedReason?: string | null;
  /** The Discussions button: every comment thread of the template, in the side sheet. */
  discussions?: {
    /** Unresolved threads. */
    openCount: number;
    /** Why comments are unavailable; the button is disabled with this as its tooltip. */
    disabledReason: string | null;
    onOpen: () => void;
  } | null;
}

// Radix Select reserves the empty string, so the saved order needs a value of its own.
const SAVED_ORDER = 'saved';

const LEAF_SORT_LABELS: readonly (readonly [LeafSortParam, string])[] = [
  ['name-asc', 'Name A → Z'],
  ['name-desc', 'Name Z → A'],
  ['amount-asc', 'Amount ↑'],
  ['amount-desc', 'Amount ↓'],
];

export function Toolbar({
  fromDate,
  toDate,
  onFromDateChange,
  onToDateChange,
  datePickersKey = 0,
  owners,
  selectedOwner,
  onOwnerChange,
  ownerDisabled = false,
  showZeroed,
  onShowZeroedChange,
  showSortCodes,
  onShowSortCodesChange,
  showIrsCodes,
  onShowIrsCodesChange,
  reviewOnly,
  onReviewOnlyChange,
  leafSort,
  onLeafSortChange,
  editMode,
  onEditModeChange,
  isDirty,
  hasStagedApprovals,
  currentTemplate,
  onSelectTemplate,
  onSaveAsNew,
  onResave,
  onSaveReview,
  isSavingReview = false,
  onRename,
  onDuplicate,
  onDelete,
  onDownloadCSV,
  isLocked = false,
  datesDisabled = false,
  onChangePeriod,
  periodOverride = null,
  onRestoreDraftPeriod,
  snapshots,
  activeBaselineId,
  latestBaselineId,
  onBaselineChange,
  approvalSummary = null,
  diffSuspendedReason = null,
  discussions = null,
}: ToolbarProps) {
  const hasTemplate = currentTemplate !== null;
  const actions = saveActions({ hasTemplate, isLocked, isDirty, hasStagedApprovals });

  // Statuses live on a template's snapshots, so without a template there is no progress to show.
  const approvalProgress =
    hasTemplate && approvalSummary ? formatApprovalProgress(approvalSummary) : null;

  const baselineLabel = (snapshot: { id: string; createdAt: Date | string }): string => {
    const when = new Date(snapshot.createdAt).toLocaleDateString(dateLocale, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
    return snapshot.id === latestBaselineId ? t('Last save · {when}', { when }) : when;
  };

  return (
    <div className="flex flex-wrap items-center justify-between gap-4 p-4 border-b bg-muted/30">
      {/* Left side: Filters */}
      <div className="flex flex-wrap items-center gap-4">
        <div className="flex items-center gap-2">
          <Label htmlFor="from-date" className="text-sm text-muted-foreground">
            {t('From')}
          </Label>
          <DatePickerInput
            key={`from-${datePickersKey}`}
            id="from-date"
            value={fromDate as TimelessDateString}
            onChange={e => onFromDateChange(e ?? '')}
            className="w-36"
            disabled={datesDisabled}
          />
        </div>

        <div className="flex items-center gap-2">
          <Label htmlFor="to-date" className="text-sm text-muted-foreground">
            {t('To')}
          </Label>
          <DatePickerInput
            key={`to-${datePickersKey}`}
            id="to-date"
            value={toDate as TimelessDateString}
            onChange={e => onToDateChange(e ?? '')}
            className="w-36"
            disabled={datesDisabled}
          />
        </div>

        <Select value={selectedOwner} onValueChange={onOwnerChange} disabled={ownerDisabled}>
          <SelectTrigger className="w-40">
            <SelectValue placeholder={t('Select owner')} />
          </SelectTrigger>
          <SelectContent>
            {owners.map(owner => (
              <SelectItem key={owner.id} value={owner.id}>
                {owner.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <div className="flex items-center gap-2">
          <Switch id="show-zeroed" checked={showZeroed} onCheckedChange={onShowZeroedChange} />
          <Label htmlFor="show-zeroed" className="text-sm cursor-pointer">
            {t('Show zeroed accounts')}
          </Label>
        </div>

        <div className="flex items-center gap-2">
          <Switch
            id="show-sort-codes"
            checked={showSortCodes}
            onCheckedChange={onShowSortCodesChange}
          />
          <Label htmlFor="show-sort-codes" className="text-sm cursor-pointer">
            {t('Sort codes')}
          </Label>
        </div>

        <div className="flex items-center gap-2">
          <Switch
            id="show-irs-codes"
            checked={showIrsCodes}
            onCheckedChange={onShowIrsCodesChange}
          />
          <Label htmlFor="show-irs-codes" className="text-sm cursor-pointer">
            {t('IRS codes')}
          </Label>
        </div>

        <div className="flex items-center gap-2">
          <Label htmlFor="leaf-sort" className="text-sm text-muted-foreground">
            <ArrowUpDown className="size-4" />
            <span className="sr-only">Sort leaves</span>
          </Label>
          <Select
            value={formatLeafSort(leafSort) ?? SAVED_ORDER}
            onValueChange={value => onLeafSortChange(parseLeafSort(value))}
          >
            <SelectTrigger id="leaf-sort" className="w-40" title="Sort the leaves of each branch">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={SAVED_ORDER}>Saved order</SelectItem>
              {LEAF_SORT_LABELS.map(([value, label]) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {hasTemplate && (
          <div className="flex items-center gap-2">
            <Switch id="needs-review" checked={reviewOnly} onCheckedChange={onReviewOnlyChange} />
            <Label htmlFor="needs-review" className="text-sm cursor-pointer">
              {t('Needs review')}
            </Label>
          </div>
        )}

        {periodOverride && (
          <div className="flex items-center gap-2">
            <Badge variant="outline" className="bg-sky-100 text-sky-800 border-sky-300">
              {t('Draft period is {from} to {to}', {
                from: periodOverride.draftFromDate,
                to: periodOverride.draftToDate,
              })}
            </Badge>
            <Button variant="ghost" size="sm" onClick={onRestoreDraftPeriod}>
              {t('Back to draft period')}
            </Button>
          </div>
        )}
      </div>

      {/* Right side: Template controls */}
      <div className="flex items-center gap-3">
        {!isLocked && (
          <div className="flex items-center gap-2">
            <Switch id="edit-mode" checked={editMode} onCheckedChange={onEditModeChange} />
            <Label htmlFor="edit-mode" className="text-sm cursor-pointer font-medium">
              {t('Edit Mode')}
            </Label>
          </div>
        )}

        {(isDirty || hasStagedApprovals) && (
          <Badge variant="outline" className="bg-amber-100 text-amber-800 border-amber-300">
            {t('Unsaved changes')}
          </Badge>
        )}

        {actions.showSaveReviewButton && (
          <Button size="sm" onClick={onSaveReview} disabled={isSavingReview}>
            <ClipboardCheck className="size-4 me-2" />
            {t('Save review')}
          </Button>
        )}

        {hasTemplate && diffSuspendedReason && (
          <Badge variant="outline" className="bg-slate-100 text-slate-700 border-slate-300">
            {diffSuspendedReason}
          </Badge>
        )}

        {approvalProgress && (
          <span className="text-sm text-muted-foreground whitespace-nowrap">
            {approvalProgress}
          </span>
        )}

        {hasTemplate && snapshots.length > 0 && (
          <div className="flex items-center gap-2">
            <Label htmlFor="baseline" className="text-sm text-muted-foreground">
              {t('Compare to')}
            </Label>
            <Select
              value={activeBaselineId ?? undefined}
              onValueChange={value => onBaselineChange(value)}
            >
              <SelectTrigger id="baseline" className="w-52">
                <SelectValue placeholder={t('Last save')} />
              </SelectTrigger>
              <SelectContent>
                {snapshots.map(snapshot => (
                  <SelectItem key={snapshot.id} value={snapshot.id}>
                    {baselineLabel(snapshot)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        {discussions &&
          (discussions.disabledReason ? (
            // aria-disabled rather than disabled: a disabled button takes no focus and fires no
            // pointer events, so its tooltip — the only place the reason is given — would never
            // show.
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="outline"
                    aria-disabled="true"
                    className="gap-2 cursor-not-allowed opacity-50"
                    data-discussions-button
                  >
                    <MessageSquare className="size-4" />
                    {t('Discussions')}
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{discussions.disabledReason}</TooltipContent>
              </Tooltip>
            </TooltipProvider>
          ) : (
            <Button
              variant="outline"
              className="gap-2"
              onClick={discussions.onOpen}
              data-discussions-button
            >
              <MessageSquare className="size-4" />
              {t('Discussions · {count} open', { count: discussions.openCount })}
            </Button>
          ))}

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" className="gap-2">
              <FileText className="size-4" />
              {currentTemplate?.name || t('No template')}
              <ChevronDown className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            {isLocked && (
              <>
                {/* A disabled item explains nothing on its own, and Radix sets pointer-events:none
                    on it, so a tooltip never fires — the reason has to be visible outright. */}
                <div className="flex items-start gap-2 px-2 py-1.5 text-xs text-amber-700">
                  <Lock className="size-3.5 mt-0.5 shrink-0" />
                  <span>{t('Locked by an annual audit sign-off. Unlock it to make changes.')}</span>
                </div>
                <DropdownMenuSeparator />
              </>
            )}
            <DropdownMenuItem onClick={onSelectTemplate}>
              <FileText className="size-4 me-2" />
              {t('Select template')}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={onSaveAsNew}>
              <Save className="size-4 me-2" />
              {t('Save as new')}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={onResave} disabled={!actions.resaveEnabled}>
              <Save className="size-4 me-2" />
              {t('Resave')}
            </DropdownMenuItem>
            {actions.showSaveReviewItem && (
              // Writes a snapshot only, never the template row, so a locked draft's sign-off still
              // holds — and it is the one way a locked draft can start tracking changes.
              <DropdownMenuItem
                onClick={onSaveReview}
                disabled={!actions.saveReviewItemEnabled || isSavingReview}
              >
                <ClipboardCheck className="size-4 me-2" />
                {t('Save review')}
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onClick={onChangePeriod} disabled={!hasTemplate || isLocked}>
              <CalendarRange className="size-4 me-2" />
              {t('Change period')}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={onRename} disabled={!hasTemplate || isLocked}>
              <Edit2 className="size-4 me-2" />
              {t('Rename')}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={onDuplicate} disabled={!hasTemplate}>
              <Copy className="size-4 me-2" />
              {tc('action', 'Duplicate')}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={onDelete}
              disabled={!hasTemplate || isLocked}
              className="text-destructive focus:text-destructive"
            >
              <Trash2 className="size-4 me-2" />
              {t('Delete')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        <Button variant="outline" onClick={onDownloadCSV}>
          <Download className="size-4 me-2" />
          {t('Download CSV')}
        </Button>
      </div>
    </div>
  );
}
