import { useCallback, useMemo, useState, type ReactElement } from 'react';
import { Merge } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog.js';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip.js';
import { Button } from '../../ui/button.js';
import { MergeChargesSelectionForm } from './merge-charges-selection-form.js';

export function MergeChargesButton(props: {
  selected: { id: string; onChange: () => void }[];
  resetMergeList: () => void;
  /** Shows the label next to the icon, for a toolbar. Without it the button is the icon alone. */
  label?: string;
}): ReactElement {
  const [open, setOpen] = useState(false);
  const { selected, resetMergeList, label } = props;
  const distinctIDs = new Set(selected.map(({ id }) => id));
  const isMergeable = distinctIDs.size > 1;
  const variant = isMergeable ? 'default' : 'outline';

  const onDone = useCallback(() => {
    setOpen(false);
    selected.map(({ onChange }) => onChange());
  }, [selected]);

  const tooltip = useMemo(() => {
    if (!isMergeable) {
      return 'Select at least two different charges to merge';
    }
    return `Merge ${distinctIDs.size} selected charges`;
  }, [isMergeable, distinctIDs.size]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Tooltip>
        {/* The span, not the button, is the tooltip trigger: a disabled button fires no pointer
            events, and the tooltip has to explain why merging is unavailable. */}
        <TooltipTrigger asChild>
          <span className="inline-flex">
            <DialogTrigger asChild>
              {label ? (
                <Button disabled={!isMergeable} variant="secondary" size="sm">
                  <Merge className="size-4" />
                  {label}
                </Button>
              ) : (
                <Button
                  disabled={!isMergeable}
                  variant={variant}
                  className="size-7.5"
                  aria-label="Merge charges"
                >
                  <Merge className="size-5" />
                </Button>
              )}
            </DialogTrigger>
          </span>
        </TooltipTrigger>
        <TooltipContent>
          <p>{tooltip}</p>
        </TooltipContent>
      </Tooltip>
      <DialogContent className="w-[90vw] sm:max-w-[95%] max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Merge Charges</DialogTitle>
        </DialogHeader>
        <MergeChargesSelectionForm
          chargeIds={Array.from(distinctIDs)}
          onDone={onDone}
          resetMergeList={resetMergeList}
        />
      </DialogContent>
    </Dialog>
  );
}
