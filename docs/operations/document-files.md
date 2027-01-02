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

- **New files go to a storage of your own, or to Cloudinary.** The server's settings decide, see
  [below](#keeping-the-files-yourself). A file stays where it was stored, whatever they say later.
- **Cloudinary** also draws the pictures of the pages of its files. An address there asks nobody who
  they are, so Accounter shows it nowhere but in the backup that a business downloads.
- **A file is never deleted**, not even with its document: books are kept for seven years. The
  database refuses to delete a row of `files`.
- **Files from before this table** have no name, size or SHA-256 in it.
- **A document can have an address and no file**, when somebody typed in a link to a file elsewhere.
  Its link opens as it is, and Accounter knows nothing about who can open it.
- **A document that has a file keeps it**: a link cannot take its place. Some documents from before
  this table show such a link beside a picture of ours. Their link can still be changed.
- **A document issued through Green Invoice** has its original there, which is what `Document.file`
  opens. The file in `files` is our copy, and the pictures are of the copy.

## Keeping the files yourself

Set one of these for the server. Without either, new files go to Cloudinary.

| Setting                  | Where new files go                                                                                                           |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| `FILE_STORAGE_CONTAINER` | A container in Azure Blob Storage, by its address. The server shows who it is with its managed identity, so there is no key. |
| `FILE_STORAGE_FOLDER`    | A folder of the machine that the server runs on: for development, and for a single server whose folder somebody backs up.    |

- **Set it when you would no longer go back** to a version from before this setting. Such a version
  shows an expense without its receipt, and books it like that.
- **The setting has to stay** once files are there. A server without it cannot open them.
- **Make a second copy.** Accounter does not. A file is at `<business>/<file>`. What is under
  `pictures/` can be drawn again, and needs no copy.

For a container:

- **Give the server's identity two rights on it, and no more**:
  `Microsoft.Storage/storageAccounts/blobServices/containers/blobs/read` and `…/blobs/add/action`.
  With the second it adds files, and can neither replace nor delete one. The ready-made roles that
  write allow all of it. A new right can take hours to work, so give them before the server starts.
- **It is the system-assigned identity** that counts. Each deployment slot has one of its own, and
  needs the rights too.

For a folder:

- **Make it yourself.** When it is missing, the server says so, and starts no empty one in its
  place. On a disk of its own, name a folder on the disk and not the disk: then the server notices
  when the disk is not there.
- **Its disk has to know hard links**, as the usual ones do. A network share may not, and then no
  file can be stored in it.

### Pictures of pages

`PAGE_PICTURES_URL` is the address of the
[service that draws pages](../../packages/page-pictures/README.md). The server has a page drawn when
somebody looks at it for the first time, and keeps the picture in the same storage. When pages are
to be drawn in another way, raise `PICTURES_VERSION` in `packages/server/src/files/open-file.ts`.

What cannot be drawn, such as a locked PDF, is tried again after an hour. Files that take long hold
up only the business that has them: at most two of the four that the server has drawn at a time are
of the same one.

Without the service, a photo is shown as it is, and so it is while the service does not answer. A
PDF has no preview then, and opens as always. AI assistants see the pages of a file only through the
service.

### Moving the files from Cloudinary

New files go to your storage as soon as it is set. With `MOVE_FILES_FROM_CLOUDINARY` the server also
moves those that are at Cloudinary, in the background and a few at a time
(`packages/server/src/files/move-files.ts`). Name one business by its id first, look at some of its
documents, and then set `all`.

- **Set up the pictures first.** Cloudinary draws the previews of the files that it has. Without
  `PAGE_PICTURES_URL`, a PDF has no preview once it has moved. With it, its first page is drawn on
  the way.
- **The addresses stay.** Each file opens at its address before, while and after it moves.
- **A file counts as moved** only once it was read back from your storage and is as large as
  Cloudinary's own list says. Usually it comes from its address. When an account is set to deliver
  smaller pictures, the server asks for the original.
- **Stop it whenever you like.** It goes on where it was. One server does it at a time. Whatever did
  not work is tried again after an hour, behind the files that have not had their turn yet.
- **Nothing is deleted at Cloudinary.** `files.moved_from` has the former address, so the files can
  be led back (`2027-01-02T08-00-00.files-moved-from.ts` says how).

The log has a line `files-moving` when it begins and after every 500 files, and a line `files-moved`
each time it gets to the end:

| Number         | What it says                                                                                                                                                                           |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `businesses`   | Whose files: `all`, or how many businesses you named.                                                                                                                                  |
| `moved`        | Files that were moved this time. `withoutPicture` of them have no preview, such as a locked PDF.                                                                                       |
| `missing`      | Files that Cloudinary does not have, or that are not on its list. They stay where they are.                                                                                            |
| `failed`       | Files that did not work this time. A line `file-not-moved` says why, for these and the missing ones.                                                                                   |
| `left`         | Files of the businesses you named that are still at Cloudinary.                                                                                                                        |
| `notCompared`  | Of all that have ever moved, files that are not on Cloudinary's list. Those of another account have none, and were moved as they came.                                                 |
| `different`    | Of all that have ever moved, files that have another size than on Cloudinary's list.                                                                                                   |
| `atCloudinary` | Files on Cloudinary's list, of all businesses.                                                                                                                                         |
| `notListed`    | Of these, files that Accounter does not know. A line `files-not-listed` says how many are in each `folder`: the id of a business, `none` (files from before December 2026) or `other`. |
| `withoutFile`  | Documents and receipts that know only an address at Cloudinary. A line `document-without-file` names each.                                                                             |

**At Cloudinary, delete only files that have moved.** `files.moved_from` has their addresses there.
What is `notListed` is of documents that were deleted or never saved, of a business that nobody
belongs to any more, or of another program that uses the same account. Accounter cannot tell which.

Before that, have your second copy, and restart the server, as files may have come since the last of
these lines. Then read the new one:

- `businesses` is `all`, and `different` is 0.
- `left` is no more than `missing`, and you have opened each missing file in Accounter. When it
  still opens, only Cloudinary's network has it. Download it, upload it as a new document, and
  delete the old document, so that nothing is booked twice. The receipt of an expense can simply be
  replaced. When it does not open and your account has backups, Cloudinary may be able to restore
  it.
- `withoutFile` is 0. Otherwise these documents still need their files at Cloudinary. Some were
  added while the server was being upgraded to the version that has the list. A new migration that
  calls `listFiles` puts them on it, as `2027-01-01T22-00-00.files-own-storage.ts` does. It leaves
  out a document whose file is in the folder of another business, which you have to look at
  yourself.
- You know the accounts of the `notCompared` files. They may have larger originals of them.

### Files from a program

`Mutation.createDocumentUploadTarget` gives a program that cannot sign in, such as the shell of an
AI assistant, an address for one new file: `POST /files/<id>?upload=…`. It works for an hour, for a
file of the type that was asked for and of up to 25 MB, and takes no other one after it
(`packages/server/src/files/receive-file.ts`). The file is then on the list. Nobody sees it until a
document gets it.

With Cloudinary, the address is one of Cloudinary's.

## When you store a new kind of file

Use `storeFile` (`packages/server/src/modules/documents/helpers/upload.helper.ts`), which puts the
file in the storage and on the list, and keep the file's id. Show the address that
`FilesProvider.addressOf` returns. Never show a `storage_key`.

Decide who else may open it in `packages/server/src/files/find-file.ts`. Without a change there, it
opens for those who read the books.
