---
'@accounter/opcn1214-generator': patch
'@accounter/shaam-uniform-format-generator': patch
'@accounter/shaam6111-generator': patch
'@accounter/pcn874-generator': patch
---

Publish only the built `dist` directory (`files` in package.json), so published tarballs include
all ESM/CJS/typings outputs and no sources, tests, `.bob` files, scripts, or documentation.
