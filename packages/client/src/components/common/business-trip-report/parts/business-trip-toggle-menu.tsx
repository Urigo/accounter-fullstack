import { useState, type ReactElement } from 'react';
import { HandCoins, MoreVertical } from 'lucide-react';
import { useCreditShareholdersBusinessTripTnS } from '../../../../hooks/use-credit-shareholders-business-trip-tns.js';
import { t } from '../../../../i18n/index.js';
import { ConfirmationModal } from '../../../common/index.js';
import { Button } from '../../../ui/button.js';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '../../../ui/dropdown-menu.js';

interface Props {
  businessTripId: string;
}

export function BusinessTripToggleMenu({ businessTripId }: Props): ReactElement {
  const [confirmCreditOpen, setConfirmCreditOpen] = useState(false);
  const { creditShareholders } = useCreditShareholdersBusinessTripTnS();

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            aria-label={t('Business trip actions')}
            onClick={event => event.stopPropagation()}
          >
            <MoreVertical className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          className="w-50"
          onClick={event => event.stopPropagation()}
        >
          <DropdownMenuLabel variant="section">{t('Summarize Trip')}</DropdownMenuLabel>
          <DropdownMenuItem onSelect={() => setConfirmCreditOpen(true)}>
            <HandCoins className="size-4" />
            {t('Credit surplus T&S')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ConfirmationModal
        open={confirmCreditOpen}
        setOpen={setConfirmCreditOpen}
        onConfirm={() => {
          creditShareholders({ businessTripId });
        }}
        title={t('Credit shareholders with travel and subsistence surplus?')}
      />
    </>
  );
}
