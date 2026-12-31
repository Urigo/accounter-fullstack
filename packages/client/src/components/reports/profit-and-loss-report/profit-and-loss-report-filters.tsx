import { useState, type ReactElement } from 'react';
import { Filter } from 'lucide-react';
import { useReportYearBounds } from '../../../hooks/use-report-year-bounds.js';
import { t } from '../../../i18n/index.js';
import { PopUpModal } from '../../common/index.js';
import { YearPickerInput } from '../../common/inputs/year-picker-input.js';
import { Button } from '../../ui/button.js';

interface ProfitAndLossReportFilterProps {
  year: number;
  setYear: (year: number) => void;
  referenceYears: number[];
  setReferenceYears: (years: number[]) => void;
}

export function ProfitAndLossReportFilter({
  year,
  setYear,
  referenceYears,
  setReferenceYears,
}: ProfitAndLossReportFilterProps): ReactElement {
  const [opened, setOpened] = useState(false);
  const { minDate, maxDate } = useReportYearBounds({ keepYears: [year, ...referenceYears] });

  return (
    <>
      <PopUpModal opened={opened} onClose={(): void => setOpened(false)} withCloseButton>
        <>
          <YearPickerInput
            label={t('Change report year')}
            value={new Date(year, 0, 1)}
            onChange={date => date && setYear(date?.getFullYear())}
            minDate={minDate}
            maxDate={maxDate}
          />
          <YearPickerInput
            type="multiple"
            label={t('Pick reference years')}
            value={referenceYears?.map(year => new Date(year, 0, 1))}
            onChange={date =>
              setReferenceYears(
                date.map(date => date.getFullYear()).filter(refYear => year !== refYear),
              )
            }
            minDate={minDate}
            maxDate={maxDate}
          />
        </>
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
