# @accounter/masav-generator

Generates MASAV (מס"ב, the Israeli Bank Clearing Center) credit-transfer files ("קובץ זיכויים"),
such as a monthly salary run. One file pays every employee, instead of entering each transfer by
hand in the bank's site.

It is a pure function: institution details, a payment date and a list of payments in, file bytes
out. It does not talk to any bank.

## Usage

```ts
import { writeFileSync } from 'node:fs'
import { generateMasavCreditFile } from '@accounter/masav-generator'

const file = generateMasavCreditFile({
  institution: {
    institutionCode: '12345678', // 8 digits, assigned by MASAV
    senderCode: '12345', // 5 digits, assigned by MASAV
    name: 'ACME PAYROLL LTD'
  },
  paymentDate: '2027-01-10',
  creationDate: '2027-01-07',
  payments: [
    {
      beneficiaryName: 'Dana Levi',
      beneficiaryId: '000000018',
      bankCode: '12',
      branchCode: '600',
      accountNumber: '123456',
      amountAgorot: 1_234_567, // ₪12,345.67
      reference: '1001', // e.g. the employee number
      periodFrom: '2026-12',
      periodTo: '2026-12'
    }
  ]
})

writeFileSync('salaries-2026-12.msv', file.bytes)
console.log(file.paymentCount, file.totalAgorot, file.warnings)
```

- **Amounts are integers in agorot.** Convert from shekels with `Math.round(shekels * 100)` at the
  edge, never with floating-point sums.
- **Every problem at once.** Invalid input throws `MasavValidationError`, whose `issues` list every
  problem with its path (`payments[3].branchCode`), so a whole payroll can be fixed in one pass.
- **Warnings** are returned, not thrown: today, two payments to the same account.
- `records` holds the same records as strings, which is handy for a preview or a test.

### What is checked

| Input                         | Rule                                                                           |
| ----------------------------- | ------------------------------------------------------------------------------ |
| `institutionCode`             | exactly 8 digits                                                               |
| `senderCode`                  | exactly 5 digits                                                               |
| `name` (institution)          | 1–30 characters, Hebrew letters and printable ASCII                            |
| `paymentDate`, `creationDate` | real dates, `YYYY-MM-DD`, 2000–2099; creation not after payment                |
| `serialNumber`                | 1–999 (default 1)                                                              |
| `textEncoding`                | one of the four in [Text fields](#text-fields) (default `CP862`)               |
| `payments`                    | 1 to 9,999,999 of them; the total fits 15 digits                               |
| `beneficiaryName`             | not empty, Hebrew letters and printable ASCII; cut to 16 characters            |
| `beneficiaryId`               | 1–9 digits with a valid Israeli check digit (IDs and company numbers share it) |
| `bankCode`                    | 1–2 digits, not zero                                                           |
| `branchCode`                  | 1–3 digits                                                                     |
| `accountNumber`               | 1–9 digits, not zero                                                           |
| `amountAgorot`                | integer, greater than zero, at most 13 digits                                  |
| `reference`                   | optional, up to 20 digits                                                      |
| `periodFrom`, `periodTo`      | optional, both or neither, `YYYY-MM`, from not after to                        |

Bank account check digits are not verified: each bank has its own algorithm.

## The file format

The layout below is the official MASAV specification for payment files, "מפרט טכני לביצוע תשלומים
באמצעות מס"ב" (listed on masav.co.il as "מפרט לבניית קובץ תשלומים", covering salaries, suppliers,
pensions and other payments). Section numbers refer to it.

### General (1.2, 1.3, 2.x)

- Every record is **128 characters**, followed by **CR LF** (positions 129–130).
- Character code: ASCII. Hebrew: see [Text fields](#text-fields).
- **N** fields hold digits only, right-aligned with leading zeros (2.4.3). **X** fields are text.
- Order: header record, movement records, total record (2.1). One physical file may hold several
  institutions, each with its own header, movements and total (2.4.1); this package writes one.
- After the last total record comes **one record of 128 nines** (2.4.2).
- **Sort order** of the movement records (2.2): bank, branch, account number, account type,
  reference. The generator sorts them; the input order does not matter.
- **Balance** (2.3): the total record holds the sum of the movement amounts and their count.

Positions are 1-based.

### Header record `K` (3.1)

| Start | Len | Type | Field                                  | Value         |
| ----: | --: | :--: | -------------------------------------- | ------------- |
|     1 |   1 |  X   | record type                            | `K`           |
|     2 |   8 |  N   | institution / subject code (מוסד/נושא) | from MASAV    |
|    10 |   2 |  N   | currency                               | `00`          |
|    12 |   6 |  N   | payment date                           | `YYMMDD`      |
|    18 |   1 |  N   | filler                                 | `0`           |
|    19 |   3 |  N   | serial number                          | `001`         |
|    22 |   1 |  N   | filler                                 | `0`           |
|    23 |   6 |  N   | file creation date                     | `YYMMDD`      |
|    29 |   5 |  N   | sending institution (מוסד שולח)        | from MASAV    |
|    34 |   6 |  N   | filler                                 | zeros         |
|    40 |  30 |  X   | institution / subject name             | right-aligned |
|    70 |  56 |  X   | filler                                 | blanks        |
|   126 |   3 |  X   | header id                              | `KOT`         |

### Movement record `1` (3.2), one per payment

| Start | Len | Type | Field                          | Value                                   |
| ----: | --: | :--: | ------------------------------ | --------------------------------------- |
|     1 |   1 |  X   | record type                    | `1`                                     |
|     2 |   8 |  N   | institution / subject code     | as in the header                        |
|    10 |   2 |  N   | currency                       | `00`                                    |
|    12 |   6 |  N   | filler                         | `000000`                                |
|    18 |   2 |  N   | bank code                      | Bank of Israel clearing code            |
|    20 |   3 |  N   | branch                         | Bank of Israel branch table             |
|    23 |   4 |  N   | account type                   | zeros for a credit                      |
|    27 |   9 |  N   | account number                 |                                         |
|    36 |   1 |  N   | filler                         | `0`                                     |
|    37 |   9 |  N   | beneficiary ID                 | ת.ז.                                    |
|    46 |  16 |  X   | beneficiary name               | right to left, print-ordered            |
|    62 |  13 |  N   | amount                         | 11 digits shekels + 2 agorot, > 0       |
|    75 |  20 |  X   | beneficiary reference (אסמכתא) | employee/supplier number, leading zeros |
|    95 |   8 |  N   | payment period                 | `YYMM` from + `YYMM` to, or zeros       |
|   103 |   3 |  N   | text code                      | zeros                                   |
|   106 |   3 |  N   | movement type                  | `006`, regular credit (זיכוי רגיל)      |
|   109 |  18 |  N   | filler                         | zeros                                   |
|   127 |   2 |  X   | filler                         | blanks                                  |

The spec also describes a paid "secondary identifiers" service that gives the reference field the
structure `EE` + 5-digit secondary id + 13 digits. This package does not use it.

### Total record `5` (3.3)

| Start | Len | Type | Field                      | Value                        |
| ----: | --: | :--: | -------------------------- | ---------------------------- |
|     1 |   1 |  X   | record type                | `5`                          |
|     2 |   8 |  N   | institution / subject code | as in the header             |
|    10 |   2 |  N   | currency                   | as in the header             |
|    12 |   6 |  N   | payment date               | as in the header             |
|    18 |   1 |  N   | filler                     | as in the header             |
|    19 |   3 |  N   | serial number              | as in the header             |
|    22 |  15 |  N   | sum of the movements       | 13 digits shekels + 2 agorot |
|    37 |  15 |  N   | filler                     | zeros                        |
|    52 |   7 |  N   | number of movements        | not zero                     |
|    59 |   7 |  N   | filler                     | zeros                        |
|    66 |  63 |  X   | filler                     | blanks                       |

### End record `9` (2.4.2)

128 times `9`, followed by CR LF like every other record.

## Text fields

The spec says only "ASCII" and, for the names, "ערוך להדפסה" (edited for printing): the institution
name right-aligned, the beneficiary name right to left. It does not name a Hebrew code page, and
banks differ, so `textEncoding` chooses one:

| `textEncoding`    | Hebrew letters (א–ת, finals included)                | Order   | Blanks of a payee's name |
| ----------------- | ---------------------------------------------------- | ------- | ------------------------ |
| `CP862` (default) | bytes `0x80`–`0x9A` ("Hebrew DOS")                   | visual  | after it                 |
| `MASAV_7BIT`      | the bytes of `&` (א) and `A`–`Z` (ב–ת), the old code | visual  | before it                |
| `WINDOWS_1255`    | bytes `0xE0`–`0xFA` ("Hebrew Windows")               | reading | before it                |
| `UTF_8`           | two bytes each, so the record is longer than 128     | reading | before it                |

`CP862` follows `omrirz/masav` and `manimorris/masav-zikuim`; `MASAV_7BIT` is the table of
`ElishaMayer/masav` as well as what Oracle NetSuite's Israeli localization writes by default. The
last two are the other choices NetSuite offers, and the side of the blanks is the one in its files.
See [Sources](#sources).

- **Ask the bank which one it reads.** Only the names depend on it. If the bank shows them garbled,
  this is the thing to change.
- **Visual order**: text that holds Hebrew is stored reversed, so a left-to-right printout reads
  correctly; runs of Latin letters and digits keep their own order. Latin-only text is unchanged.
- **Reading order**: text is stored as it is typed.
- **Printable ASCII** is itself in all of them. In the 7-bit code a Latin capital is therefore the
  same byte as a Hebrew letter, so the bank may show a Latin name in Hebrew letters.
- **Alignment**: the institution name is right-aligned, as the spec says.
- **Truncation**: a beneficiary name longer than 16 characters keeps its first 16 (before it is
  reversed). A longer institution name is an error, since it is set once.
- **Normalization**: Hebrew points are stripped; geresh, gershayim and maqaf become `'`, `"` and
  `-`; whitespace collapses. Any other character outside Hebrew letters and printable ASCII is an
  error.

Confirm these with a first, small test upload (see below).

## Before the first real upload

A file can only be sent for an institution that MASAV has registered. The business needs, from MASAV
through its bank:

1. **The institution / subject code** (`institutionCode`, 8 digits) for the payment subject, such as
   salaries.
2. **The sending institution code** (`senderCode`, 5 digits).
3. The bank's service for uploading MASAV payment files enabled on the paying account, with its
   signing and approval rules. Each bank names it differently; ask the bank's business desk.

The spec points to MASAV's customer onboarding department (מחלקת צירוף לקוחות) for details.

Then send a file with one small payment and check, in the bank's preview, that the beneficiary name,
account and amount read correctly before uploading a full payroll.

## Sketch: building a salary run in Accounter

Not implemented. How the server could feed this package later:

1. **Bank details.** `accounter_schema.employees` has `national_id` but no bank account. A small
   migration (or a table keyed by the employee's business id) would add bank, branch and account
   number, editable on the employee's page.
2. **MASAV codes.** The institution and sender codes belong to the paying business: two columns in
   its admin context.
3. **Amounts.** The salaries module (`packages/server/src/modules/salaries`) already has one record
   per employee and month, with the net pay (`direct_payment_amount`). A resolver such as
   `salaryMasavFile(month, paymentDate)` would read the month's records through the salaries
   provider, join each employee's name, ID and bank details, convert net pay to agorot, and return
   the file (base64) with its total and warnings, for the client to download.
4. **Checks before download.** Show the total next to the payroll's net-pay total, list employees
   with no bank details or no salary record, and surface the generator's warnings.

## Sources

- **MASAV, "מפרט טכני לביצוע תשלומים באמצעות מס"ב"**, the specification the layout above is taken
  from. Linked from MASAV's specifications page (masav.co.il) as "מפרט לבניית קובץ תשלומים";
  retrieved 2026-12-10 from
  `https://masavprodstorage.blob.core.windows.net/masasv-prod-blob/wp-content/uploads/2025/11/מונגשmifrat_zikuim.pdf`.
- Open-source implementations, read for the parts the spec leaves open (Hebrew encoding, name
  order); no code was copied:
  - [ElishaMayer/masav](https://github.com/ElishaMayer/masav) (TypeScript): CRLF after every record
    including the nines; names reversed; maps Hebrew to its own ASCII table.
  - [omrirz/masav](https://github.com/omrirz/masav) (Python): CP862, names reversed ("Masav reads
    the name last byte first").
  - [manimorris/masav-zikuim](https://github.com/manimorris/masav-zikuim) (TypeScript): CP862 via
    `iconv-lite`, names reversed.
  - [ShaynaFishman/MasavSubmitter](https://github.com/ShaynaFishman/MasavSubmitter) (Python).
- **Oracle NetSuite's Israeli localization**, whose "Israeli EFT File Generator" offers MASAV (its
  default), Hebrew DOS-862, Hebrew Windows-1255 and UTF8: the 7-bit table, the order and the blanks
  above are those of files it made from sample payments on 2026-12-31. Its
  [guide](https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/section_162444859855.html)
  says to use the default for MASAV's own site and to choose the right encoding for a bank.

The implementations agree with the spec on every position above. They differ on the final record
(some omit its CR LF; one writes 127 nines), where this package follows the spec: 128 nines and a CR
LF.
