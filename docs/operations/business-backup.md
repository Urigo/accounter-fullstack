# The Backup of a Business

An owner or an accountant of a business downloads its books as one ZIP file, on the Backup page
(`/backup`). The Israeli bookkeeping rules ask for such a backup in the first week of every quarter,
without the program and kept at another place than the books
([section 25(ו)](https://he.wikisource.org/wiki/%D7%94%D7%95%D7%A8%D7%90%D7%95%D7%AA_%D7%9E%D7%A1_%D7%94%D7%9B%D7%A0%D7%A1%D7%94_%28%D7%A0%D7%99%D7%94%D7%95%D7%9C_%D7%A4%D7%A0%D7%A7%D7%A1%D7%99_%D7%97%D7%A9%D7%91%D7%95%D7%A0%D7%95%D7%AA%29)).
It is not what a deployment is restored from: that is a backup of the whole database.

## What is in the file

| Path                        | What it is                                                                                |
| --------------------------- | ----------------------------------------------------------------------------------------- |
| `tables/<table>.csv`        | The rows of the business, in the columns of the database. An empty table has no file.     |
| `files/<table>/<id>/<name>` | Files that the database holds, such as those of salary payments.                          |
| `contents.csv`              | Every file with its number of rows, size and SHA-256. An empty table has `0` rows here.   |
| `README.txt`                | For whoever opens it years later: what is here and what is not, in Hebrew and in English. |

- All tables are from one moment: they are read in one `REPEATABLE READ` transaction.
- In a CSV file, nothing between two commas is a missing value and `""` is an empty text. Excel
  opens the files, and `COPY … FROM … WITH (FORMAT csv, HEADER)` reads each into a table with the
  same columns.
- Excel runs a text that begins with `=`, `+`, `-` or `@` as a formula, and others write some of the
  texts, such as the name on an invoice. Those have a `'` before them, and so have texts that begin
  with a `'`. Whoever takes one off always has the original.
- Not in it: the files of invoices and receipts, which are not in the database (the links to them
  are), and everything in `LEFT_OUT` of `packages/server/src/backup/tables.ts`, such as who may come
  in, passwords and keys.

## When you add a table

`packages/server/src/backup/tables.ts` decides what is in a backup:

- A table with an `owner_id` is in it, without a change there.
- For any other table `backup.integration.test.ts` fails until you decide. Give it a condition that
  finds the rows of a business (`FOUND_BY`, or `BANK_LINES` for what a bank sent), or put it in
  `LEFT_OUT` under the reason.
- A table that holds a secret, or says who may come in, belongs in `LEFT_OUT` even with an
  `owner_id`. The test fails for a table or a column whose name sounds like one.
- A column that holds a whole file belongs in `FILE_COLUMNS`.

## How it is made

`POST /backup` (`packages/server/src/backup/backup-plugin.ts`) writes the file while it sends it, so
neither the rows nor the file are ever whole in memory. Only a person who is signed in gets one:
access tokens, API keys and AI assistants are refused.

- Each one is in the audit trail as `BACKUP_DOWNLOADED`, and [in the log](logging.md#who-came-in).
- A business has one at a time, and each server makes two. Others are told to try again in a minute.
- It holds a database connection until its last row is read. Up to 32 MB wait in memory for a slow
  connection, so most backups give it back long before the download ends. A reader who then takes
  nothing for a minute loses the download, so that the next one gets its turn.
- When something fails midway, the answer breaks off. The page hands over only a file whose last
  record arrived, so nobody keeps half a backup without knowing it.
