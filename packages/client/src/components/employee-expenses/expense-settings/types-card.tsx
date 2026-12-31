import { useState, type ReactElement } from 'react';
import { Pencil, Plus } from 'lucide-react';
import { EmployeeExpenseScope } from '../../../gql/schema-types.js';
import { TRIP_CATEGORY_LABELS } from '../../../helpers/business-trips.js';
import { t } from '../../../i18n/index.js';
import { cn } from '../../../lib/utils.js';
import { Badge } from '../../ui/badge.js';
import { Button } from '../../ui/button.js';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../ui/card.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../ui/table.js';
import { SCOPE_LABELS } from '../labels.js';
import { ExpenseTypeDialog, type EditedType } from './expense-type-dialog.js';
import { NetSuiteCategoriesDialog, type NetSuiteCategory } from './netsuite-categories-dialog.js';

/** What employees choose from, and what each type means for the books. */
export function TypesCard({
  types,
  netSuiteCategories,
  onChange,
}: {
  types: readonly EditedType[];
  /** The categories of a connected NetSuite account that no type stands for yet */
  netSuiteCategories: readonly NetSuiteCategory[];
  onChange: () => void;
}): ReactElement {
  const [edited, setEdited] = useState<EditedType | 'new' | null>(null);
  const [adding, setAdding] = useState(false);

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1.5">
            <CardTitle>{t('Types of expenses')}</CardTitle>
            <CardDescription>
              {t('What employees choose from when they send in an expense.')}
            </CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            {netSuiteCategories.length > 0 && (
              <Button variant="outline" onClick={() => setAdding(true)}>
                {t('Add from NetSuite')}
              </Button>
            )}
            <Button variant="outline" onClick={() => setEdited('new')}>
              <Plus className="size-4" />
              {t('Add a type')}
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('Name')}</TableHead>
              <TableHead>{t('Used for')}</TableHead>
              <TableHead>{t('On a trip it counts as')}</TableHead>
              <TableHead>{t('Tax category')}</TableHead>
              <TableHead>{t('Receipt')}</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {types.map(type => (
              <TableRow key={type.id} className={cn(!type.isActive && 'text-hc-fg-2')}>
                <TableCell className="font-medium">
                  <span className="flex flex-wrap items-center gap-2">
                    {type.name}
                    {!type.isActive && <Badge variant="outline">{t('Not offered')}</Badge>}
                  </span>
                </TableCell>
                <TableCell>{SCOPE_LABELS[type.scope]}</TableCell>
                <TableCell>
                  {type.tripCategory ? TRIP_CATEGORY_LABELS[type.tripCategory] : '–'}
                </TableCell>
                <TableCell>
                  {type.scope === EmployeeExpenseScope.Trip
                    ? t('The one of business trips')
                    : (type.taxCategory?.name ?? (
                        <span className="text-amber-800">{t('Not chosen')}</span>
                      ))}
                </TableCell>
                <TableCell>{type.needsReceipt ? t('Needed') : t('Not needed')}</TableCell>
                <TableCell className="text-end">
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => setEdited(type)}
                    aria-label={t('Change {name}', { name: type.name })}
                  >
                    <Pencil className="size-4" />
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
      {edited && (
        <ExpenseTypeDialog
          type={edited === 'new' ? null : edited}
          onClose={() => setEdited(null)}
          onSaved={onChange}
        />
      )}
      {adding && (
        <NetSuiteCategoriesDialog
          categories={netSuiteCategories}
          onClose={() => setAdding(false)}
          onAdded={onChange}
        />
      )}
    </Card>
  );
}
