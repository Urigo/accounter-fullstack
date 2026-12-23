import type { ReactElement } from 'react';
import { PanelTopClose, PanelTopOpen } from 'lucide-react';
import { t } from '../../../i18n/index.js';
import { Button } from '../../ui/button.js';
import { Tooltip } from '../index.js';

export function ToggleExpansionButton(props: {
  toggleExpansion: (value: React.SetStateAction<boolean>) => void;
  isExpanded: boolean;
  onClickAction?: (state: boolean) => void;
}): ReactElement {
  const { toggleExpansion, isExpanded, onClickAction } = props;

  return (
    <Tooltip content={t('Expand info')}>
      <Button
        variant={isExpanded ? 'default' : 'outline'}
        onClick={event => {
          event.stopPropagation();
          toggleExpansion(i => {
            onClickAction?.(i);
            return !i;
          });
        }}
        className="size-7.5"
      >
        {isExpanded ? <PanelTopClose className="size-5" /> : <PanelTopOpen className="size-5" />}
      </Button>
    </Tooltip>
  );
}
