---
'@accounter/server': patch
'@accounter/client': patch
'@accounter/modern-poalim-scraper': patch
---

Use what Node.js and the platform provide instead of five packages:

- **server:** UUID v5 from `node:crypto` instead of `uuid` (same ids, checked against an
  independent implementation); Windows-1255 decoding with `TextDecoder` instead of `iconv-lite`;
  the OCR prompt as plain lines instead of `strip-indent`, which left 24 spaces at the start of
  every line it sent to the model.
- **client:** `dequal` instead of `deep-equal`. `useStableValue` compares each refetched result, and
  `deep-equal` took hundreds of milliseconds for a few hundred charges; `dequal` takes under one. It
  also compares strictly: `null` no longer equals `undefined`, nor `1` equal `'1'`.
- **modern-poalim-scraper:** `crypto.randomUUID()` instead of `uuid`; drops `node-fetch`, which
  nothing imported.
