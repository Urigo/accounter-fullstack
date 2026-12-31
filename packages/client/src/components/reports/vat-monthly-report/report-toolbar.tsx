import type { ReactElement } from 'react';
import { Search } from 'lucide-react';
import { t } from '../../../i18n/index.js';
import { Input } from '../../ui/input.js';
import { Label } from '../../ui/label.js';
import { Switch } from '../../ui/switch.js';
import type { VatReportRowFilter } from './utils.js';

/** Search across every list of the report, and the "only not approved" switch. */
export function ReportToolbar({
  value,
  onChange,
}: {
  value: VatReportRowFilter;
  onChange: (value: VatReportRowFilter) => void;
}): ReactElement {
  return (
    <div className="flex flex-wrap items-center gap-4">
      <div className="relative w-full max-w-sm">
        <Search className="absolute start-2.5 top-2.5 size-4 text-muted-foreground" />
        <Input
          type="search"
          placeholder={t('Search counterparty, document, description')}
          aria-label={t('Search the report')}
          className="ps-8"
          value={value.search}
          onChange={event => onChange({ ...value, search: event.target.value })}
        />
      </div>
      <div className="flex items-center gap-2">
        <Switch
          id="vat-report-only-not-approved"
          checked={value.onlyNotApproved}
          onCheckedChange={checked => onChange({ ...value, onlyNotApproved: checked })}
        />
        <Label htmlFor="vat-report-only-not-approved">{t('Only not approved')}</Label>
      </div>
    </div>
  );
}
