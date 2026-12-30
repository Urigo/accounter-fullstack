import type { ReactElement } from 'react';
import { ChevronRight } from 'lucide-react';
import { t } from '../../i18n/index.js';
import { cn } from '../../lib/utils.js';
import { Button } from '../ui/button.js';
import { Tooltip } from './tooltip.js';

interface Props {
  isExpanded: boolean;
  onToggle: () => void;
}

/** The chevron at the leading edge of a table row that opens and closes the row's details. */
export function ExpandRowButton({ isExpanded, onToggle }: Props): ReactElement {
  const label = isExpanded ? t('Collapse info') : t('Expand info');
  return (
    <Tooltip asChild content={label}>
      <Button
        variant="ghost"
        size="icon"
        aria-label={label}
        aria-expanded={isExpanded}
        onClick={event => {
          event.stopPropagation();
          onToggle();
        }}
        className="size-7"
      >
        <ChevronRight
          className={cn(
            'size-4 transition-transform rtl:rotate-180',
            isExpanded && 'rotate-90 rtl:rotate-90',
          )}
        />
      </Button>
    </Tooltip>
  );
}
