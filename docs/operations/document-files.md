# The Files of Documents

Invoices, receipts and other documents have a file: a PDF, a scan or a photo. Accounter keeps it,
and opens it only for people who may see it.

## Who can open a file

`GET /files/<id>` opens a file, and `GET /files/<id>/pages/<n>` a picture of one of its pages
(`packages/server/src/files/files-plugin.ts`). A file opens for:

- **whoever reads the books of its business**: owners and accountants, and demo viewers. They are
  signed in, or use an access token;
- **an employee, for a receipt**: their own, and those of people whose expenses wait for them to
  decide on;
- **whoever has a link to it** that is less than ten minutes old. `Query.documentFileLink` makes one
  for an owner or an accountant. It is for programs that cannot sign in, such as the shell of an AI
  assistant. It keeps working until it expires, also for somebody who was not meant to have it.

Everybody else gets the same answer as for a file that does not exist. In a browser, somebody who is
not signed in is led to sign in, and then to the file.

Each time is [in the log](logging.md#who-came-in), and so is each refusal.

## Where the files are

The table `files` has a row for every file: its business, where it is (`storage`, `storage_key`),
what it was called when it was uploaded, its type, size and SHA-256. `documents.file_id` and
`employee_expenses.receipt_file_id` name a file by its id. Only the server knows where a file is, so
files can move to another storage without a change to any document.

- **The storage is Cloudinary for now.** It also draws the pictures of the pages. An address there
  asks nobody who they are, so Accounter shows it nowhere but in the backup that a business
  downloads.
- **A file is never deleted**, not even with its document: books are kept for seven years. The
  database refuses to delete a row of `files`.
- **Files from before this table** have no name, size or SHA-256 in it.
- **A document can have an address and no file**, when somebody typed in a link to a file elsewhere.
  Its link opens as it is, and Accounter knows nothing about who can open it.
- **A document that has a file keeps it**: a link cannot take its place. Some documents from before
  this table show such a link beside a picture of ours. Their link can still be changed.
- **A document issued through Green Invoice** has its original there, which is what `Document.file`
  opens. The file in `files` is our copy, and the pictures are of the copy.

## When you store a new kind of file

Use `storeFile` (`packages/server/src/modules/documents/helpers/upload.helper.ts`), which puts the
file in the storage and on the list, and keep the file's id. Show the address that
`FilesProvider.addressOf` returns. Never show a `storage_key`.

Decide who else may open it in `packages/server/src/files/find-file.ts`. Without a change there, it
opens for those who read the books.
