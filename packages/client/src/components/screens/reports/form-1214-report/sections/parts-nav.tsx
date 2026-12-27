import type { ReactElement } from 'react';
import { t } from '../../../../../i18n/index.js';
import { FORM_1214_AMOUNT_PARTS } from '../form-layout.js';

/** The parts of the form's first page; the others come from the form's layout. */
const FIRST_PAGE_PARTS = [
  { id: 'declarations', letter: 'א', title: 'פרטים על החברה ונספחים' },
  { id: 'company', letter: 'ב', title: 'פרטים על החברה' },
  { id: 'related-companies', letter: 'ג', title: 'חברות קשורות' },
  { id: 'shareholders', letter: 'ד', title: 'בעלי מניות' },
  { id: 'preparer', letter: 'ה', title: 'הצהרת מנהלי החברה' },
];

/** Links to the parts of the form, in the form's order. */
export function Form1214PartsNav(): ReactElement {
  const parts = [
    ...FIRST_PAGE_PARTS,
    ...FORM_1214_AMOUNT_PARTS.map(part => ({
      id: part.id,
      letter: part.letter,
      title: part.title,
    })),
  ];
  return (
    <nav aria-label={t('Parts of the form')} className="flex flex-wrap gap-1.5" lang="he">
      {parts.map(part => (
        <a
          key={part.id}
          href={`#${part.id}`}
          title={part.title}
          className="inline-flex h-7 items-center gap-1 rounded-md border bg-card px-2 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          {part.letter ? (
            <span className="font-semibold text-foreground">{part.letter}</span>
          ) : null}
          <span className={part.letter ? 'hidden sm:inline' : undefined}>{part.title}</span>
        </a>
      ))}
    </nav>
  );
}
