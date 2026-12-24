---
'@accounter/server': patch
'@accounter/etana-scraper': patch
'@accounter/etherscan-scraper': patch
'@accounter/kraken-scraper': patch
---

Verify the database server's certificate on every TLS connection. The server, the invitation
cleanup, SQL codegen and the crypto importers encrypted the connection but accepted any certificate.
A database whose certificate comes from a private CA now needs `NODE_EXTRA_CA_CERTS`.
