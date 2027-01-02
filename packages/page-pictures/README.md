# @accounter/page-pictures

A small HTTP service that gets a file and answers with a JPEG picture of one of its pages. Accounter
shows invoices and receipts that way.

The files come by email from anyone, and a file can be made to take over the program that opens it.
So this program is kept apart: it holds no secrets, calls nothing and knows nothing about Accounter.
File in, picture out.

## Use

```bash
yarn workspace @accounter/page-pictures build
yarn workspace @accounter/page-pictures start

curl --data-binary @invoice.pdf -o page-1.jpg http://localhost:4010/pages/1
```

`POST /pages/<n>` takes the bytes of the file as the body. Pages count from 1. The header
`x-page-count` says how many there are, with a picture and with `NO_SUCH_PAGE`. Everything that is
not a picture is JSON: `{ "error": "<CODE>" }`.

`POST /pages/<n>?dpi=150` asks for a smaller picture, for a reader that pays for every byte, such as
an AI assistant. From 50 to 200, which is the usual size.

| Status | Code             | When                                                                                         |
| ------ | ---------------- | -------------------------------------------------------------------------------------------- |
| `200`  |                  | The picture, as `image/jpeg`.                                                                |
| `404`  | `NO_SUCH_PAGE`   | The file has fewer pages.                                                                    |
| `413`  | `TOO_LARGE`      | The file has more than 50 MB, or it unpacks into more than 1 GB or 268 megapixels.           |
| `415`  | `UNKNOWN_KIND`   | It is none of the kinds below. Only its first bytes count, not what the caller says.         |
| `422`  | `DAMAGED`        | It cannot be read, or the page is a scan that cannot be read and the picture would be empty. |
| `422`  | `LOCKED`         | A PDF that asks for a password to be opened.                                                 |
| `422`  | `TOO_SLOW`       | It took longer than the time limit, counted from when its turn came.                         |
| `503`  | `BUSY`           | Too many wait already, or no process could be started. `retry-after` says when to ask again. |
| `503`  | `NOT_CLOSED_OFF` | It can reach an address of `MUST_NOT_REACH`.                                                 |

Only `BUSY` is worth asking again. A client that hangs up ends its drawing, or gives up its place
among those who wait.

`GET /health` answers `200` when a test page could be drawn, and `503` otherwise.

| Setting              | Default | Meaning                                      |
| -------------------- | ------- | -------------------------------------------- |
| `PORT`               | `4010`  | `0` takes any free port.                     |
| `DRAWINGS_AT_ONCE`   | `2`     | Ten more may wait for each of them.          |
| `TIME_LIMIT_SECONDS` | `20`    | For one drawing. What takes longer is ended. |
| `MUST_NOT_REACH`     |         | See [below](#closing-it-off).                |

The service listens on every address of the machine and asks nobody who they are. Only Accounter's
server should be able to reach it.

`startPagePictures({ port, drawingsAtOnce, timeLimitMs, mustNotReach })` starts it from code, and
resolves to `{ port, close }`. Another program can also start `dist/main.js` with `fork` of
`node:child_process`: then it ends with that program, however that one ends. The first line it
prints is `{"port":4010}`.

After that it prints one line for each file. Nothing in it says whose file it was:

```json
{ "kind": "pdf", "bytes": 84213, "page": 1, "pages": 2, "milliseconds": 74, "outcome": "DRAWN" }
```

The outcome is `DRAWN`, one of the codes above, or one of these, which only the log tells apart:
`HUNG_UP` (the client did), `CRASHED` (answered as `DAMAGED`), `KILLED` (the system ended the
process, most likely because the machine has too little memory; answered as `TOO_LARGE`) and
`NOT_STARTED` (answered as `BUSY`).

`SIGTERM` lets what runs finish, answers `BUSY` to what waits, and then ends the service. That can
take as long as the time limit.

## What it draws

- **PDF**, with [pdf.js](https://github.com/mozilla/pdf.js), the viewer of Firefox: also stamps,
  signatures, highlights and filled-in forms.
- **TIFF**: every image in it is a page.
- **HEIC/HEIF, JPEG, PNG, GIF, WebP and AVIF**: one page each. Of an animation, the first image.

A page fits into 1654×2339 pixels, which is A4 at 200 dpi, on white, with JPEG quality 85. PDF pages
are scaled to fit. Photos are only ever made smaller, and turned the way the file says.

Simple invoices name Arial, Times or Courier and bring no font along. Their letters are then drawn
with [Arimo](https://github.com/googlefonts/arimo), [Tinos](https://github.com/googlefonts/tinos)
and [Cousine](https://github.com/googlefonts/cousine), which were made to take their place, and have
Hebrew and the shekel sign. The fonts that pdf.js brings have neither.

What it does not do:

- Arabic, Chinese and other letters that are neither in the file nor in these three fonts are boxes.
  Only where the machine has fonts of its own, those are used for such letters, and for other fonts
  that a file names and does not bring along.
- A form that consists only of XFA (made with Adobe LiveCycle) shows the page that asks for another
  viewer.
- A part of a page that cannot be read, such as a logo, is left out without a word. Only a page that
  is empty because of that is `DAMAGED`. Broken JBIG2 images come out white and cannot be noticed.
- Photos in HEIC come out slightly paler than on an iPhone, as their colour profile is not applied.
- Very large scans are `TOO_LARGE`: A3 in colour at 600 dpi, or A4 at 1200 dpi.
- A long till roll gets narrow, as all of it has to fit. A fax in TIFF with its coarse resolution
  (204×98 dpi) looks squashed.

## What the sandbox stops, and what it does not

Each file is opened in a process of its own, which ends before the answer goes out. So nothing of
one customer's file is left when the next one is opened. The next process is started ahead, with its
libraries loaded and an empty environment, and waits for its one file.

It runs under [Node's permission model](https://nodejs.org/docs/latest-v26.x/api/permissions.html).
Code in it that asks Node gets an error when it tries to

- read anything but its own code and libraries (not `/etc/hosts`, not a folder's list of files),
- write a file,
- open a connection, wait for one, or look up an address,
- start a process or a thread, or load a native library (it needs both to start, and gives them up
  before it reads the file),
- run text as code.

It is ended at the time limit, when it takes more than 1 GB of memory (looked at every 50
milliseconds, so it can be somewhat more for a moment), and when the service is gone.

**This is a seat belt, not a wall.** Node's documentation says so itself: the permission model "does
not provide security guarantees in the presence of malicious code". It binds JavaScript that asks
Node. It does not bind native code, which does not ask (the canvas, for one, finds the fonts of the
machine by itself):

- JPEG, PNG, GIF, WebP, AVIF and TIFF are read by the native libraries inside sharp. A file that
  exploits a bug in one of them has every right of the user that the service runs as: to read files,
  to open connections, and to interfere with other processes of that user, such as the next drawing.
- PDF and HEIC are safer. They are read in JavaScript and WebAssembly, the fonts in a PDF too. Only
  shapes, letters and finished pixels reach native code.
- Even without native code, a process can send signals to other processes of the same user.

What can be gained that way has to be limited from outside. Where Accounter's server starts it on
the same machine and as the same user, a file that takes over native code can read what that server
can read.

### Closing it off

Run the service in a container of its own
(`docker build -f docker/Dockerfile --target page-pictures .` makes the image): no secrets, no way
out to the network, a read-only file system, a user without rights, and a memory limit.

The way out is easily left open by mistake, and nothing would show it. So name what it must not
reach, and it makes sure of that itself:

```bash
MUST_NOT_REACH="1.1.1.1:443 10.0.0.4:5432"
```

It tries these addresses when it starts, and every ten minutes. While one of them answers, be it
with a refusal, the service opens no files, and `/health` answers `503` and names it under
`canReach`. Take one on the internet, and one that your other servers use, such as the database.

`canFindNames` in the same answer says whether it can look up names. That alone does not stop it.
But a question for a name can carry something out as well, so better close this way too.

**Memory:** plan 1.3 GB for each drawing at once, and 300 MB for the service and the process that
waits. Usual files need much less: 180 MB for an invoice, 340 MB for a scanned page.

## Libraries

| Library                                                        | For                     | Licence                                           |
| -------------------------------------------------------------- | ----------------------- | ------------------------------------------------- |
| [pdfjs-dist](https://github.com/mozilla/pdf.js)                | PDF                     | Apache-2.0                                        |
| [@napi-rs/canvas](https://github.com/Brooooooklyn/canvas)      | the surface for pdf.js  | MIT                                               |
| [sharp](https://github.com/lovell/sharp)                       | photos and TIFF         | Apache-2.0, with libvips under LGPL-3.0-or-later  |
| [libheif-js](https://github.com/catdad-experiments/libheif-js) | HEIC                    | LGPL-3.0, as a separate file that can be replaced |
| Arimo, Tinos, Cousine (`@expo-google-fonts/*`)                 | letters not in the file | OFL-1.1                                           |

sharp's ready-made library cannot read HEIC because of the patents on HEVC. libheif-js can, and its
licence does not cover those patents either.

## Tests

```bash
yarn workspace @accounter/page-pictures test
```

They build the package, start the real service and look at the pictures it draws. They are not part
of the repo-wide `yarn test`, which does not build it first. They have a
[workflow of their own](../../.github/workflows/page-pictures-test.yml).
