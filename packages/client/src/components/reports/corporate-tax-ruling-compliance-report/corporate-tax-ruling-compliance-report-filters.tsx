import { useState, type ReactElement } from 'react';
import { Filter } from 'lucide-react';
import { useReportYearBounds } from '../../../hooks/use-report-year-bounds.js';
import { t } from '../../../i18n/index.js';
import { PopUpModal } from '../../common/index.js';
import { YearPickerInput } from '../../common/inputs/year-picker-input.js';
import { Button } from '../../ui/button.js';

interface CorporateTaxRulingComplianceReportFilterProps {
  years: number[];
  setYears: (years: number[]) => void;
}

export function CorporateTaxRulingComplianceReportFilter({
  years,
  setYears,
}: CorporateTaxRulingComplianceReportFilterProps): ReactElement {
  const [opened, setOpened] = useState(false);
  const { minDate, maxDate } = useReportYearBounds({ keepYears: years });

  return (
    <>
      <PopUpModal opened={opened} onClose={(): void => setOpened(false)} withCloseButton>
        <YearPickerInput
          type="multiple"
          label={t('Pick years')}
          value={years?.map(year => new Date(year, 0, 1))}
          onChange={date => setYears(date.map(date => date.getFullYear()))}
          minDate={minDate}
          maxDate={maxDate}
        />
      </PopUpModal>
      <Button
        variant="outline"
        size="icon"
        className="size-7.5"
        onClick={(): void => setOpened(true)}
      >
        <Filter className="size-5" />
      </Button>
    </>
  );
}
