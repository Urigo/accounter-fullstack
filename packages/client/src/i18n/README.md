# Interface language (English and Hebrew)

The app's interface is in English or Hebrew. The user picks in the header; the choice is kept in the
browser (`accounter-lang`) and English is the default. Hebrew also turns the page right-to-left.

## How text is translated

English stays in the source and is its own key:

```tsx
import { t } from '../../i18n/index.js';

<Button>{t('Save')}</Button>
<p>{t('Showing {shown} of {total} charges', { shown, total })}</p>
```

- `t` is a plain function, not a hook. It works in components, column definitions, constants, toasts
  and validation messages alike. The language is fixed for the life of the page, and changing it
  reloads.
- The Hebrew is in `he/*.json`, one file per area of the app: `{ "Save": "שמירה" }`. The key is the
  English exactly as passed to `t`, placeholders included. The files share one namespace.
- In Hebrew the page loads the dictionary as a script of its own, before the app's code
  (`hebrew-dictionary.ts` in the package root, a Vite plugin). In English nothing of it is loaded.
  Do not import a dictionary from the app, and keep top-level `await` out of `index.ts`: it splits
  the entry chunk into dozens of files.
- A sentence with no Hebrew falls back to English, so nothing breaks when a translation is missing.
  `__tests__/dictionary.test.ts` lists what is missing and fails on it.

## What to wrap

Wrap text a person reads: headings, labels, buttons, placeholders, tooltips, `aria-label`, `title`,
table headers, empty states, toasts, dialog text, validation and error messages.

Do not wrap:

- Data: anything that came from the server, user input, names, ids, currencies, dates, numbers.
- Strings the code compares, stores or sends: enum values, object keys, `value=` of an option, URL
  parts, query-string values, GraphQL documents, CSS classes, test ids, `console.*` messages, keys
  of React lists.
- Text that is already Hebrew, and the Israeli tax forms (1214, 973, 901א, 1342, 6111, the
  securities report, payslips and forms 101/102/106/126). Those reproduce official documents and are
  Hebrew in both languages. Translate only the English controls around them.
- Text in files under `__tests__`, in `*.test.*` and in `*.stories.*`.

## Rules

- One whole sentence per `t` call. Never glue translated fragments together: word order differs in
  Hebrew. `t('Delete {count} charges?', { count })`, not `t('Delete') + count + t('charges?')`.
- A template literal with values becomes placeholders: `` `Page ${n} of ${m}` `` becomes
  `t('Page {n} of {m}', { n, m })`.
- A sentence with an element inside it (a link, bold text) is split at the element, each part a
  sentence of its own that reads naturally alone.
- A count that changes the noun gets one sentence per case, chosen in code:
  `count === 1 ? t('1 charge') : t('{count} charges', { count })`.
- A label that is also used as a value (an option whose text is its value) keeps the English as the
  value and translates only what is shown.
- The key must be a string literal, so the test can find it. For a label that comes from a map, wrap
  each literal in the map: `{ PAID: t('Paid') }`.
- Keep English wording as it is. Do not rewrite it while wrapping it.

## Text from the server

The server writes its errors and warnings in English, for every reader: the web app, AI agents, the
logs. The app translates them when it shows them, so nothing changes on the server:

```tsx
import { serverText } from '../../i18n/server-text.js'

;<li>{serverText(error)}</li>
```

- GraphQL errors are translated on arrival, for urql and Relay alike. Do not translate
  `error.message` again. Text inside the data (a `CommonError`'s `message`, a list of `errors` or
  `warnings`, an issue of a tax form) goes through `serverText` where it is shown.
- The Hebrew is in `server-he/*.json`. The key is the sentence as the server's source writes it,
  with a number for each value: `` `Business ${name} is unbalanced` `` is
  `"Business {0} is unbalanced"`. The Hebrew places the same numbers where it needs them. A value
  that is itself a server message or phrase is translated too.
- `__tests__/server-text.test.ts` reads the server's source and fails on a message with no Hebrew,
  and on Hebrew for a message that is gone. It prints the missing keys. Words the server puts into a
  message in a way the test cannot read are in `server-he/fragments.json`, which it skips.
- `server-he` is loaded beside the app, only in Hebrew, and the first answer from the server waits
  for it.
- A message is written for a person: a whole sentence in one template literal, not glued from
  fragments across functions, which the test cannot read.

## Dates

- A date that spells out a month or a weekday uses the interface's language: `formatMonthYear` and
  `formatLongDate` from `src/helpers/dates.ts`, or `toLocaleDateString(dateLocale, …)`.
- A date in digits uses `formatTimelessDate`, or `toLocaleDateString(numericDateLocale)`.
- Do not show a month name from date-fns' `format`: it is English in both languages.
- Never parse a displayed date back, or use one as a key. Group and sort by `yyyy-MM`.
- The browser's own date fields (`<input type="date">`) follow the browser's language, not ours.

## Right-to-left

- Use direction-aware classes: `ms-*`/`me-*`, `ps-*`/`pe-*`, `start-*`/`end-*`, `text-start`/
  `text-end`, `border-s`/`border-e`, `rounded-s-*`/`rounded-e-*`. Not `ml-*`, `pr-*`, `left-*`,
  `text-right` and the like. Centring with `left-1/2 -translate-x-1/2` is the exception.
- An icon that points along the reading direction (a chevron or arrow meaning "next", "back",
  "open") gets `rtl:rotate-180` (or `rtl:-scale-x-100`). Icons that do not point stay as they are.
- Numbers, amounts, dates, ids and code stay left-to-right. Inside Hebrew text, wrap a mixed value
  in `<bdi>` or give its element `dir="ltr"` when it would otherwise be reordered.
- An amount always needs that: with nothing around it, `$ -468.00` shows as `468.00- $`. Write
  `<bdi dir="ltr">{amount.formatted}</bdi>`, or `ltr(amount.formatted)` for a value inside `t`.
- Data that starts with a number and goes on in Latin letters (`2010 Accounts payable`) turns around
  too. Write `<bdi>{name}</bdi>`, or `isolated(name)` where only a string fits, such as the label of
  an option. Facts joined in one line take `inOneLine([country, nights])`, which leaves out the
  empty ones and isolates each.
- A column of amounts sits on the right in both languages, so the digits line up:
  `text-end rtl:text-start` on the cell, or `items-end rtl:items-start` when it is a flex column.

## One English word, two Hebrew words

"Open" is a status on a deposit and a button on a row; Hebrew needs "פתוח" for one and "פתיחה" for
the other. When that happens, use `tc(context, source)` at the place that needs the other meaning:

```tsx
<Button>{tc('action', 'Open')}</Button>
```

Its dictionary key is the English followed by the context in square brackets, `"Open [action]"`, and
these live in `he/shell.json`. English is unchanged, and a missing context falls back to the plain
translation. The same English must never have two different translations under one key:
`__tests__/dictionary.test.ts` fails when two files disagree.

## Hebrew style

- Plain, modern, concise Hebrew, as in Israeli banking and accounting software. No nikud.
- Buttons and actions are action nouns, which are gender-neutral: "שמירה", "ביטול", "מחיקה",
  "עריכה", "הוספה", "סינון", "חיפוש", "ייצוא", "הורדה", "העלאה". Not imperatives ("שמור").
- Address the user in the plural when a sentence must address them ("בחרו", "נסו שוב").
- Keep product and standard names in Latin: Accounter, Green Invoice, Deel, PCN874, SHAAM 6111,
  MASAV, IBAN, SWIFT, CSV, PDF.
- Quotes inside Hebrew abbreviations are the gershayim in the word: מע"מ, ח"פ, עו"ש, דו"ח, סה"כ. In
  JSON write them as `\"`.

## Glossary

Use these terms everywhere, so the same thing has one name.

| English                         | Hebrew                        |
| ------------------------------- | ----------------------------- |
| Charge                          | חיוב                          |
| Transaction                     | תנועה                         |
| Document                        | מסמך                          |
| Invoice / Tax invoice           | חשבונית / חשבונית מס          |
| Receipt                         | קבלה                          |
| Invoice-receipt                 | חשבונית מס קבלה               |
| Credit invoice                  | חשבונית זיכוי                 |
| Proforma                        | חשבון עסקה                    |
| Ledger                          | הנהלת חשבונות                 |
| Ledger record                   | פקודת יומן                    |
| Business ledger (card)          | כרטסת                         |
| Debit / Credit                  | חובה / זכות                   |
| Balance                         | יתרה                          |
| Amount                          | סכום                          |
| Business                        | עסק                           |
| Counterparty                    | צד נגדי                       |
| Client / Supplier               | לקוח / ספק                    |
| Owner                           | בעלים                         |
| Financial account               | חשבון פיננסי                  |
| Bank account / Credit card      | חשבון בנק / כרטיס אשראי       |
| Financial entity                | ישות פיננסית                  |
| Tax category                    | קטגוריית מס                   |
| Sort code                       | קוד מיון                      |
| Tag                             | תגית                          |
| VAT                             | מע"מ                          |
| VAT report                      | דו"ח מע"מ                     |
| Income tax / Corporate tax      | מס הכנסה / מס חברות           |
| Withholding tax                 | ניכוי במקור                   |
| Tax Authority                   | רשות המסים                    |
| National Insurance              | ביטוח לאומי                   |
| Report                          | דו"ח                          |
| Trial balance                   | מאזן בוחן                     |
| Profit and loss                 | רווח והפסד                    |
| Balance sheet                   | מאזן                          |
| Annual audit                    | ביקורת שנתית                  |
| Depreciation                    | פחת                           |
| Fixed asset                     | רכוש קבוע                     |
| Securities                      | ניירות ערך                    |
| Bank deposit                    | פיקדון בנקאי                  |
| Exchange rate                   | שער חליפין                    |
| Currency                        | מטבע                          |
| Business trip                   | נסיעת עסקים                   |
| Contract                        | חוזה                          |
| Payroll                         | שכר                           |
| Salary                          | משכורת                        |
| Payslip                         | תלוש שכר                      |
| Employee / Employer             | עובד / מעסיק                  |
| Gross / Net                     | ברוטו / נטו                   |
| Pension fund                    | קרן פנסיה                     |
| Training fund                   | קרן השתלמות                   |
| Severance                       | פיצויים                       |
| Vacation / Sick / Reserve duty  | חופשה / מחלה / מילואים        |
| Accountant                      | רואה חשבון                    |
| Accountant approval             | אישור רואה חשבון              |
| Approved / Pending / Unapproved | מאושר / ממתין / לא מאושר      |
| Missing info                    | מידע חסר                      |
| Match / Matching                | התאמה                         |
| Discussion                      | דיון                          |
| Description                     | תיאור                         |
| Date / Value date               | תאריך / תאריך ערך             |
| Reference                       | אסמכתא                        |
| Fee                             | עמלה                          |
| Conversion                      | המרה                          |
| Dividend / Interest             | דיבידנד / ריבית               |
| Settings                        | הגדרות                        |
| Filter / Filters                | סינון / מסננים                |
| Search                          | חיפוש                         |
| Save / Cancel / Delete / Edit   | שמירה / ביטול / מחיקה / עריכה |
| Add / Create / Update           | הוספה / יצירה / עדכון         |
| Upload / Download / Export      | העלאה / הורדה / ייצוא         |
| Loading…                        | טוען…                         |
| Year / Month / Quarter          | שנה / חודש / רבעון            |
| Total                           | סה"כ                          |
