# @accounter-toolkit/green-invoice-graphql

## 0.9.0

### Minor Changes

- [#5986](https://github.com/Urigo/accounter-fullstack/pull/5986) [`9f8a50e`](https://github.com/Urigo/accounter-fullstack/commit/9f8a50ea38bb95be3b823902d3d71eda9b870dd6) Thanks [@Urigo](https://github.com/Urigo)! - The package is now ESM only and needs Node.js 22.12 or later (`green-invoice-graphql`: 22.15, as
  before). The API is unchanged. CommonJS code can still `require()` it on those versions; the separate
  CommonJS build is gone. Files under `dist` moved: `dist/esm`, `dist/cjs` and `dist/typings` are now
  just `dist`, so import from the package name. The npm package holds only the build, no longer the
  tests and sources.

- [#5924](https://github.com/Urigo/accounter-fullstack/pull/5924) [`2679c4f`](https://github.com/Urigo/accounter-fullstack/commit/2679c4f228fdce6f9dd4bb620b25c53946bafb4a) Thanks [@Urigo](https://github.com/Urigo)! - Move to graphql 17. Responses are the same; the wording of some validation and variable errors is
  graphql 17's (for example `Argument "Query.node(id:)" of type "ID!" is required, but it was not
  provided.`). `@accounter/green-invoice-graphql` now depends on graphql 17.1.0.

- [#4632](https://github.com/Urigo/accounter-fullstack/pull/4632) [`0aecf53`](https://github.com/Urigo/accounter-fullstack/commit/0aecf535d624a3f4c233075e8fde6faac67f4053) Thanks [@renovate](https://github.com/apps/renovate)! - Generate the SDK with GraphQL Code Generator v6 (`typescript` 6, `typescript-operations` 6). Schema
  types now live in their own generated module (still re-exported from the package root), and operation
  result types follow the v6 nullability rules: a nullable field is typed `T | null` and is always
  present, instead of optional (`field?: T | null`).

- [#4592](https://github.com/Urigo/accounter-fullstack/pull/4592) [`66402a5`](https://github.com/Urigo/accounter-fullstack/commit/66402a500987c81b2d3fc530694b0f996430983c) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Type the Green Invoice `Date` scalar as a `yyyy-mm-dd` string pattern
  (`` `${number}-${number}-${number}` ``) instead of `string`, matching the server's
  `TimelessDateString`, so document dates need no type assertion downstream.

- [#529](https://github.com/Urigo/accounter-fullstack/pull/529) [`abd0493`](https://github.com/Urigo/accounter-fullstack/commit/abd0493a80c7da683ac67ac268a45abec9e8f936) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Migrate from GraphQL Mesh v0 to v1. The REST API is now composed with `mesh-compose` into a supergraph,
  the typed SDK is generated with GraphQL Code Generator, and operations run in-process through
  `@graphql-mesh/fusion-runtime`. The public API is unchanged (`init`, `getMeshSDK`, `Sdk` and the
  generated type names), and the runtime Mesh dependencies drop from eight packages to two.
  `getMeshSDK` also accepts an optional `fetch` in its context, for example to run tests offline.
  The `GreenInvoiceNew` source is split into `GreenInvoiceFileUpload` and `GreenInvoiceOpenBanking`
  so that each sets its `queryStringOptions` at source level, the only level Mesh's config accepts
  (this also removes the `Configuration file is not valid!` warnings v0's `mesh build` printed). The
  query strings sent to the API are unchanged.

- [#5700](https://github.com/Urigo/accounter-fullstack/pull/5700) [`712acd2`](https://github.com/Urigo/accounter-fullstack/commit/712acd22b34698e470330d68df587b0051e7fd07) Thanks [@Urigo](https://github.com/Urigo)! - Move to `@graphql-mesh/transport-connect` 0.13.5 (the renamed `@graphql-mesh/transport-rest`) and `@omnigraph/json-schema` 0.114, which run on graphql 16 and 17 and Mesh's v2 logger.
  
  What changes for callers:
  
  - Path arguments are URL-encoded, and query strings encode spaces as `%20`.
  - A non-JSON error response (a 5xx HTML page) throws `Upstream HTTP Error` instead of returning the page as data.
  - `format: date` inputs (`fromDate`, `toDate`) are sent as given, `2026-12-16`, not converted to a timestamp.
  - At `debug` and `trace`, the client logs each request's method and URL, and no longer headers or bodies.

- [#4948](https://github.com/Urigo/accounter-fullstack/pull/4948) [`46dacae`](https://github.com/Urigo/accounter-fullstack/commit/46dacaedb5b1c3f47db731b88f207072ee1a2974) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Reuse Green Invoice access tokens across requests. The package adds `GreenInvoiceTokenCache`, which
  caches a token per API key ID until 5 minutes before it expires and shares one token request between
  concurrent callers, and `createGreenInvoiceSdk`, an SDK that takes its token from that cache on each
  call and, if the API answers 401, drops the token and retries once with a new one (a replacement that
  is rejected too is dropped as well). The cache keeps only a hash of each secret, and
  `invalidate(id)` evicts a removed key entirely. `obtainAccessToken` and `isUnauthorizedError` are
  exported too; `init` is unchanged. The server now keeps one app-wide token cache instead of
  requesting a new token for every GraphQL operation that calls Green Invoice, and clears it when
  Green Invoice credentials are replaced or deleted. Each eviction (`invalidate(id)` or `clear()`)
  advances the cache's `epoch`; an SDK built from credentials read before an eviction
  (`createGreenInvoiceSdk`'s `epoch` option) gets uncached tokens, so a removed key can't put its token
  back.

### Patch Changes

- [#4634](https://github.com/Urigo/accounter-fullstack/pull/4634) [`9c833a1`](https://github.com/Urigo/accounter-fullstack/commit/9c833a1af7a27d9aa0677e8db3648f061ea98439) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@graphql-mesh/fusion-runtime@1.12.3` ↗︎](https://www.npmjs.com/package/@graphql-mesh/fusion-runtime/v/1.12.3) (from `1.12.1`, in `dependencies`)

- [#4663](https://github.com/Urigo/accounter-fullstack/pull/4663) [`b614910`](https://github.com/Urigo/accounter-fullstack/commit/b614910b987cc59885ece1001e15df401f9ef75d) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@graphql-mesh/transport-rest@0.12.3` ↗︎](https://www.npmjs.com/package/@graphql-mesh/transport-rest/v/0.12.3) (from `0.12.2`, in `dependencies`)

- [#4725](https://github.com/Urigo/accounter-fullstack/pull/4725) [`6a5f5b6`](https://github.com/Urigo/accounter-fullstack/commit/6a5f5b68ac675498cc3164ffc960d20c5524623c) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@graphql-mesh/transport-rest@0.12.4` ↗︎](https://www.npmjs.com/package/@graphql-mesh/transport-rest/v/0.12.4) (from `0.12.3`, in `dependencies`)

- [#4771](https://github.com/Urigo/accounter-fullstack/pull/4771) [`b13ce9c`](https://github.com/Urigo/accounter-fullstack/commit/b13ce9c11b690909367418625e2307421bae54f2) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@graphql-mesh/fusion-runtime@1.13.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/fusion-runtime/v/1.13.0) (from `1.12.3`, in `dependencies`)

- [#4772](https://github.com/Urigo/accounter-fullstack/pull/4772) [`593ec81`](https://github.com/Urigo/accounter-fullstack/commit/593ec810870358bee0d9d0b5806e03bd32ee735b) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@graphql-mesh/fusion-runtime@1.13.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/fusion-runtime/v/1.13.0) (from `1.12.3`, in `dependencies`)

- [#4773](https://github.com/Urigo/accounter-fullstack/pull/4773) [`f92ab61`](https://github.com/Urigo/accounter-fullstack/commit/f92ab612b56409ed71d733e888b62838b5300fbf) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@graphql-mesh/fusion-runtime@1.13.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/fusion-runtime/v/1.13.0) (from `1.12.3`, in `dependencies`)

- [#4801](https://github.com/Urigo/accounter-fullstack/pull/4801) [`66464f8`](https://github.com/Urigo/accounter-fullstack/commit/66464f894b95cc5abb558c3a73bdb1ddc243ff14) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@graphql-mesh/fusion-runtime@1.13.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/fusion-runtime/v/1.13.0) (from `1.12.3`, in `dependencies`)

- [#4874](https://github.com/Urigo/accounter-fullstack/pull/4874) [`1dec193`](https://github.com/Urigo/accounter-fullstack/commit/1dec19379335c45fe21a7d4bd7667921783ac8da) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@graphql-mesh/fusion-runtime@1.13.1` ↗︎](https://www.npmjs.com/package/@graphql-mesh/fusion-runtime/v/1.13.1) (from `1.13.0`, in `dependencies`)

- [#4894](https://github.com/Urigo/accounter-fullstack/pull/4894) [`aceaaf6`](https://github.com/Urigo/accounter-fullstack/commit/aceaaf6e20b5f77623489edd58ce5dc10cde0969) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@graphql-mesh/fusion-runtime@1.13.1` ↗︎](https://www.npmjs.com/package/@graphql-mesh/fusion-runtime/v/1.13.1) (from `1.13.0`, in `dependencies`)

- [#4895](https://github.com/Urigo/accounter-fullstack/pull/4895) [`22fa0ec`](https://github.com/Urigo/accounter-fullstack/commit/22fa0ec02054f9286449c18253315fdad8394650) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@graphql-mesh/fusion-runtime@1.13.1` ↗︎](https://www.npmjs.com/package/@graphql-mesh/fusion-runtime/v/1.13.1) (from `1.13.0`, in `dependencies`)

- [#4896](https://github.com/Urigo/accounter-fullstack/pull/4896) [`c1a9d43`](https://github.com/Urigo/accounter-fullstack/commit/c1a9d43cc77faa4b88ab8a9b0322d8dfe39c1a97) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@graphql-mesh/fusion-runtime@1.13.1` ↗︎](https://www.npmjs.com/package/@graphql-mesh/fusion-runtime/v/1.13.1) (from `1.13.0`, in `dependencies`)

- [#4898](https://github.com/Urigo/accounter-fullstack/pull/4898) [`e02265e`](https://github.com/Urigo/accounter-fullstack/commit/e02265e2e2d4f6dd1a1139aa786cdb14a3304b36) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@graphql-mesh/fusion-runtime@1.13.2` ↗︎](https://www.npmjs.com/package/@graphql-mesh/fusion-runtime/v/1.13.2) (from `1.13.1`, in `dependencies`)

- [#4913](https://github.com/Urigo/accounter-fullstack/pull/4913) [`0331df4`](https://github.com/Urigo/accounter-fullstack/commit/0331df4e3289bbce5a5dc236b09732d5ed35a892) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@graphql-mesh/fusion-runtime@1.13.2` ↗︎](https://www.npmjs.com/package/@graphql-mesh/fusion-runtime/v/1.13.2) (from `1.13.1`, in `dependencies`)

- [#4914](https://github.com/Urigo/accounter-fullstack/pull/4914) [`89ae7a9`](https://github.com/Urigo/accounter-fullstack/commit/89ae7a990e6c9bc2c24843b7c26b7eeb3fdbd404) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@graphql-mesh/fusion-runtime@1.13.4` ↗︎](https://www.npmjs.com/package/@graphql-mesh/fusion-runtime/v/1.13.4) (from `1.13.2`, in `dependencies`)

- [#4923](https://github.com/Urigo/accounter-fullstack/pull/4923) [`40572a6`](https://github.com/Urigo/accounter-fullstack/commit/40572a61467039821782104d41c45ed10faa2448) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`graphql@16.15.0` ↗︎](https://www.npmjs.com/package/graphql/v/16.15.0) (from `16.14.2`, in `dependencies`)

- [#4947](https://github.com/Urigo/accounter-fullstack/pull/4947) [`6acbc70`](https://github.com/Urigo/accounter-fullstack/commit/6acbc70c0c9a955a7547cbcb2ee6d2ae21d9cfbc) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Added dependency [`@graphql-hive/logger@1.1.1` ↗︎](https://www.npmjs.com/package/@graphql-hive/logger/v/1.1.1) (to `dependencies`)

- [#4959](https://github.com/Urigo/accounter-fullstack/pull/4959) [`2d25547`](https://github.com/Urigo/accounter-fullstack/commit/2d2554794b59f3e252bdf0b7f3d7c2de3c779b17) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@graphql-mesh/fusion-runtime@1.13.5` ↗︎](https://www.npmjs.com/package/@graphql-mesh/fusion-runtime/v/1.13.5) (from `1.13.4`, in `dependencies`)

- [#5034](https://github.com/Urigo/accounter-fullstack/pull/5034) [`94dc10f`](https://github.com/Urigo/accounter-fullstack/commit/94dc10f32833c2d3f406c890c57e5e40a57b0005) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@graphql-hive/logger@1.2.0` ↗︎](https://www.npmjs.com/package/@graphql-hive/logger/v/1.2.0) (from `1.1.1`, in `dependencies`)
    - Updated dependency [`@graphql-mesh/fusion-runtime@1.14.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/fusion-runtime/v/1.14.0) (from `1.13.5`, in `dependencies`)

- [#5084](https://github.com/Urigo/accounter-fullstack/pull/5084) [`f8d5f8c`](https://github.com/Urigo/accounter-fullstack/commit/f8d5f8c22452c685f97b3e267642625cca5d4147) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@graphql-mesh/transport-rest@0.12.5` ↗︎](https://www.npmjs.com/package/@graphql-mesh/transport-rest/v/0.12.5) (from `0.12.4`, in `dependencies`)

- [#5111](https://github.com/Urigo/accounter-fullstack/pull/5111) [`eae42de`](https://github.com/Urigo/accounter-fullstack/commit/eae42de930fa83503321b4249e3de71e9ef7824f) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@graphql-mesh/fusion-runtime@1.14.2` ↗︎](https://www.npmjs.com/package/@graphql-mesh/fusion-runtime/v/1.14.2) (from `1.14.0`, in `dependencies`)

- [#5157](https://github.com/Urigo/accounter-fullstack/pull/5157) [`3430297`](https://github.com/Urigo/accounter-fullstack/commit/343029747ec96ba642aeba28c7ed89ef99680d6e) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@graphql-mesh/fusion-runtime@1.15.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/fusion-runtime/v/1.15.0) (from `1.14.2`, in `dependencies`)

- [#5163](https://github.com/Urigo/accounter-fullstack/pull/5163) [`19f2757`](https://github.com/Urigo/accounter-fullstack/commit/19f27572836c7636c0203f9466acd60f7ceae9a1) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@graphql-hive/logger@2.0.0` ↗︎](https://www.npmjs.com/package/@graphql-hive/logger/v/2.0.0) (from `1.2.0`, in `dependencies`)
    - Updated dependency [`@graphql-mesh/fusion-runtime@2.0.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/fusion-runtime/v/2.0.0) (from `1.15.0`, in `dependencies`)

- [#529](https://github.com/Urigo/accounter-fullstack/pull/529) [`abd0493`](https://github.com/Urigo/accounter-fullstack/commit/abd0493a80c7da683ac67ac268a45abec9e8f936) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Added dependency [`@graphql-mesh/fusion-runtime@1.12.1` ↗︎](https://www.npmjs.com/package/@graphql-mesh/fusion-runtime/v/1.12.1) (to `dependencies`)
    - Added dependency [`@graphql-mesh/transport-rest@0.12.2` ↗︎](https://www.npmjs.com/package/@graphql-mesh/transport-rest/v/0.12.2) (to `dependencies`)
    - Removed dependency [`@graphql-mesh/config@0.111.1` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.111.1) (from `dependencies`)
    - Removed dependency [`@graphql-mesh/cross-helpers@0.4.16` ↗︎](https://www.npmjs.com/package/@graphql-mesh/cross-helpers/v/0.4.16) (from `dependencies`)
    - Removed dependency [`@graphql-mesh/http@0.109.1` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.109.1) (from `dependencies`)
    - Removed dependency [`@graphql-mesh/json-schema@0.112.4` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.112.4) (from `dependencies`)
    - Removed dependency [`@graphql-mesh/runtime@0.109.1` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.109.1) (from `dependencies`)
    - Removed dependency [`@graphql-mesh/store@0.107.1` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.107.1) (from `dependencies`)
    - Removed dependency [`@graphql-mesh/types@0.107.1` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.107.1) (from `dependencies`)
    - Removed dependency [`@graphql-mesh/utils@0.107.1` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.107.1) (from `dependencies`)
    - Removed dependency [`path@0.12.7` ↗︎](https://www.npmjs.com/package/path/v/0.12.7) (from `dependencies`)

- [#5700](https://github.com/Urigo/accounter-fullstack/pull/5700) [`712acd2`](https://github.com/Urigo/accounter-fullstack/commit/712acd22b34698e470330d68df587b0051e7fd07) Thanks [@Urigo](https://github.com/Urigo)! - dependencies updates:
    - Updated dependency [`@graphql-mesh/fusion-runtime@3.0.8` ↗︎](https://www.npmjs.com/package/@graphql-mesh/fusion-runtime/v/3.0.8) (from `2.0.0`, in `dependencies`)
    - Added dependency [`@graphql-mesh/transport-connect@0.13.5` ↗︎](https://www.npmjs.com/package/@graphql-mesh/transport-connect/v/0.13.5) (to `dependencies`)
    - Removed dependency [`@graphql-mesh/transport-rest@0.12.5` ↗︎](https://www.npmjs.com/package/@graphql-mesh/transport-rest/v/0.12.5) (from `dependencies`)

- [#5924](https://github.com/Urigo/accounter-fullstack/pull/5924) [`2679c4f`](https://github.com/Urigo/accounter-fullstack/commit/2679c4f228fdce6f9dd4bb620b25c53946bafb4a) Thanks [@Urigo](https://github.com/Urigo)! - dependencies updates:
    - Updated dependency [`graphql@17.1.0` ↗︎](https://www.npmjs.com/package/graphql/v/17.1.0) (from `16.15.0`, in `dependencies`)

- [#5929](https://github.com/Urigo/accounter-fullstack/pull/5929) [`1a60ad0`](https://github.com/Urigo/accounter-fullstack/commit/1a60ad076d08daf28dfb435687ef6628d4d86727) Thanks [@Urigo](https://github.com/Urigo)! - dependencies updates:
    - Updated dependency [`@graphql-mesh/fusion-runtime@3.0.16` ↗︎](https://www.npmjs.com/package/@graphql-mesh/fusion-runtime/v/3.0.16) (from `3.0.8`, in `dependencies`)
    - Updated dependency [`@graphql-mesh/transport-connect@0.14.2` ↗︎](https://www.npmjs.com/package/@graphql-mesh/transport-connect/v/0.14.2) (from `0.13.5`, in `dependencies`)

- [#6044](https://github.com/Urigo/accounter-fullstack/pull/6044) [`b91c913`](https://github.com/Urigo/accounter-fullstack/commit/b91c9139985f5e5cea0b4049098855d240f2f088) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@graphql-mesh/fusion-runtime@3.0.17` ↗︎](https://www.npmjs.com/package/@graphql-mesh/fusion-runtime/v/3.0.17) (from `3.0.16`, in `dependencies`)
    - Updated dependency [`@graphql-mesh/transport-connect@0.14.3` ↗︎](https://www.npmjs.com/package/@graphql-mesh/transport-connect/v/0.14.3) (from `0.14.2`, in `dependencies`)

- [#6077](https://github.com/Urigo/accounter-fullstack/pull/6077) [`5d04f23`](https://github.com/Urigo/accounter-fullstack/commit/5d04f235a872babd00f2aff1c9bbcc7f7fe80861) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@graphql-mesh/fusion-runtime@3.0.18` ↗︎](https://www.npmjs.com/package/@graphql-mesh/fusion-runtime/v/3.0.18) (from `3.0.17`, in `dependencies`)

- [#6169](https://github.com/Urigo/accounter-fullstack/pull/6169) [`7fe9d29`](https://github.com/Urigo/accounter-fullstack/commit/7fe9d293c186feea655c2fcecea93d8a5575d45e) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@graphql-mesh/fusion-runtime@3.0.19` ↗︎](https://www.npmjs.com/package/@graphql-mesh/fusion-runtime/v/3.0.19) (from `3.0.18`, in `dependencies`)

- [#4947](https://github.com/Urigo/accounter-fullstack/pull/4947) [`6acbc70`](https://github.com/Urigo/accounter-fullstack/commit/6acbc70c0c9a955a7547cbcb2ee6d2ae21d9cfbc) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Stop logging credentials and personal data:
  
  - The Green Invoice Mesh client sets its transport log level from a new `GREEN_INVOICE_LOG_LEVEL`
    env var (`trace` | `debug` | `info` | `warn` | `error`, default `info`; an unknown value warns
    and falls back to `info`). The generic `DEBUG` / `LOG_LEVEL` no longer turn on the REST
    transport's request dumps (`Authorization: Bearer …` headers and response bodies). Adds
    `@graphql-hive/logger` as a dependency.
  - The server's log level comes from a new, validated `SERVER_LOG_LEVEL` (`debug` | `info` | `warn` |
    `error`, default `info`; an unknown value fails startup). It is one setting for Yoga and Hive,
    which forwards its logs to Yoga's logger, and `DEBUG=1` no longer adds per-request debug lines.
  - Recovery-reserve calculation no longer prints employee first names or reserve amounts.
  - A rejected JWT logs only its jose `code` and `message`, never the claims; an expired one isn't
    logged.
  - A failed document upload from a URL logs only the URL's host and the error class, and `Not a valid
    URL` no longer echoes the value.
  - `formatFinancialIntAmount` rounds without warning, and the VAT report rounds its pre-VAT amounts
    before formatting them.
  - Removed per-render `no image url` / `no file url` logs, and the `console.error`s ahead of
    accommodation `BusinessTripError`s. Updating a business that isn't a Green Invoice client no
    longer warns.
  - `business(id)` for a missing business is a `NOT_FOUND` `GraphQLError`, instead of a masked
    `Unexpected error.`

- [#5813](https://github.com/Urigo/accounter-fullstack/pull/5813) [`54d0bc8`](https://github.com/Urigo/accounter-fullstack/commit/54d0bc8fb9d2a88fb5a504c4fd78208eacce5235) Thanks [@Urigo](https://github.com/Urigo)! - Build with TypeScript 7.1 (`tsc` 7.1.2). The emitted JavaScript is unchanged apart from where a few
  comments land; declaration files differ only in union member order and quote style.

## 0.8.7

### Patch Changes

- [#4007](https://github.com/Urigo/accounter-fullstack/pull/4007) [`a549838`](https://github.com/Urigo/accounter-fullstack/commit/a549838ec8d2b909dadb73115171949065b6e842) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@graphql-mesh/config@0.108.46` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.108.46) (from `0.108.45`, in `dependencies`)
    - Updated dependency [`@graphql-mesh/cross-helpers@0.4.15` ↗︎](https://www.npmjs.com/package/@graphql-mesh/cross-helpers/v/0.4.15) (from `0.4.14`, in `dependencies`)
    - Updated dependency [`@graphql-mesh/http@0.106.44` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.106.44) (from `0.106.43`, in `dependencies`)
    - Updated dependency [`@graphql-mesh/json-schema@0.109.44` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.109.44) (from `0.109.43`, in `dependencies`)
    - Updated dependency [`@graphql-mesh/runtime@0.106.40` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.106.40) (from `0.106.39`, in `dependencies`)
    - Updated dependency [`@graphql-mesh/store@0.104.40` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.104.40) (from `0.104.39`, in `dependencies`)
    - Updated dependency [`@graphql-mesh/types@0.104.30` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.104.30) (from `0.104.29`, in `dependencies`)
    - Updated dependency [`@graphql-mesh/utils@0.104.38` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.104.38) (from `0.104.37`, in `dependencies`)

- [#4057](https://github.com/Urigo/accounter-fullstack/pull/4057) [`9d7b4ff`](https://github.com/Urigo/accounter-fullstack/commit/9d7b4ff93bcbd19146aca8a6957625632ad1a53d) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@graphql-mesh/json-schema@0.110.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.110.0) (from `0.109.44`, in `dependencies`)

- [#4079](https://github.com/Urigo/accounter-fullstack/pull/4079) [`3a2b7a9`](https://github.com/Urigo/accounter-fullstack/commit/3a2b7a94e595b68b11ae324da99ac833359df0c8) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@graphql-mesh/config@0.109.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.109.0) (from `0.108.46`, in `dependencies`)

- [#4080](https://github.com/Urigo/accounter-fullstack/pull/4080) [`886c168`](https://github.com/Urigo/accounter-fullstack/commit/886c1689697d5f770d2bd043d2fd7cc1012c4f4a) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@graphql-mesh/http@0.107.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.107.0) (from `0.106.44`, in `dependencies`)

- [#4081](https://github.com/Urigo/accounter-fullstack/pull/4081) [`f899b37`](https://github.com/Urigo/accounter-fullstack/commit/f899b37a1561ef168398d122f214d9802178707d) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@graphql-mesh/store@0.105.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.105.0) (from `0.104.40`, in `dependencies`)

- [#4082](https://github.com/Urigo/accounter-fullstack/pull/4082) [`ea402d9`](https://github.com/Urigo/accounter-fullstack/commit/ea402d9b473152e6e6822dcf4366b291b5f0ddf6) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@graphql-mesh/json-schema@0.110.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.110.0) (from `0.109.44`, in `dependencies`)

- [#4083](https://github.com/Urigo/accounter-fullstack/pull/4083) [`9a2a475`](https://github.com/Urigo/accounter-fullstack/commit/9a2a475b70132c9934ed9b2294e581e3449750ca) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@graphql-mesh/runtime@0.107.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.107.0) (from `0.106.40`, in `dependencies`)

- [#4084](https://github.com/Urigo/accounter-fullstack/pull/4084) [`2a8a770`](https://github.com/Urigo/accounter-fullstack/commit/2a8a770021e4f8da3ead4e0346f4f0e65ad569c2) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@graphql-mesh/store@0.105.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.105.0) (from `0.104.40`, in `dependencies`)

- [#4087](https://github.com/Urigo/accounter-fullstack/pull/4087) [`233be0b`](https://github.com/Urigo/accounter-fullstack/commit/233be0b01cd0eded279573b42219112bc2083d3f) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@graphql-mesh/types@0.105.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.105.0) (from `0.104.30`, in `dependencies`)

- [#4088](https://github.com/Urigo/accounter-fullstack/pull/4088) [`0be1ce2`](https://github.com/Urigo/accounter-fullstack/commit/0be1ce2377dad3e3585bf0d6fb703fc18d5c605d) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@graphql-mesh/json-schema@0.110.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.110.0) (from `0.109.44`, in `dependencies`)
    - Updated dependency [`@graphql-mesh/utils@0.105.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.105.0) (from `0.104.38`, in `dependencies`)

- [#4101](https://github.com/Urigo/accounter-fullstack/pull/4101) [`0e724c3`](https://github.com/Urigo/accounter-fullstack/commit/0e724c318b801b9ec616732cc1391da8915946c6) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@graphql-mesh/config@0.109.1` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.109.1) (from `0.109.0`, in `dependencies`)
    - Updated dependency [`@graphql-mesh/cross-helpers@0.4.16` ↗︎](https://www.npmjs.com/package/@graphql-mesh/cross-helpers/v/0.4.16) (from `0.4.15`, in `dependencies`)
    - Updated dependency [`@graphql-mesh/http@0.107.1` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.107.1) (from `0.107.0`, in `dependencies`)
    - Updated dependency [`@graphql-mesh/json-schema@0.110.1` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.110.1) (from `0.110.0`, in `dependencies`)
    - Updated dependency [`@graphql-mesh/runtime@0.107.1` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.107.1) (from `0.107.0`, in `dependencies`)
    - Updated dependency [`@graphql-mesh/store@0.105.1` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.105.1) (from `0.105.0`, in `dependencies`)
    - Updated dependency [`@graphql-mesh/types@0.105.1` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.105.1) (from `0.105.0`, in `dependencies`)
    - Updated dependency [`@graphql-mesh/utils@0.105.1` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.105.1) (from `0.105.0`, in `dependencies`)

- [#4121](https://github.com/Urigo/accounter-fullstack/pull/4121) [`b28d745`](https://github.com/Urigo/accounter-fullstack/commit/b28d745456f135d952437ca5ad7056f6188aae33) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@graphql-mesh/config@0.109.1` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.109.1) (from `0.109.0`, in `dependencies`)
    - Updated dependency [`@graphql-mesh/cross-helpers@0.4.16` ↗︎](https://www.npmjs.com/package/@graphql-mesh/cross-helpers/v/0.4.16) (from `0.4.15`, in `dependencies`)
    - Updated dependency [`@graphql-mesh/http@0.107.1` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.107.1) (from `0.107.0`, in `dependencies`)
    - Updated dependency [`@graphql-mesh/json-schema@0.110.1` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.110.1) (from `0.110.0`, in `dependencies`)
    - Updated dependency [`@graphql-mesh/runtime@0.107.1` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.107.1) (from `0.107.0`, in `dependencies`)
    - Updated dependency [`@graphql-mesh/store@0.105.1` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.105.1) (from `0.105.0`, in `dependencies`)
    - Updated dependency [`@graphql-mesh/types@0.105.1` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.105.1) (from `0.105.0`, in `dependencies`)
    - Updated dependency [`@graphql-mesh/utils@0.105.1` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.105.1) (from `0.105.0`, in `dependencies`)

- [#4209](https://github.com/Urigo/accounter-fullstack/pull/4209) [`34d4c12`](https://github.com/Urigo/accounter-fullstack/commit/34d4c126f017b92d02b56de4b473f3075baa1996) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@graphql-mesh/config@0.111.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.111.0) (from `0.109.1`, in `dependencies`)
    - Updated dependency [`@graphql-mesh/http@0.109.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.109.0) (from `0.107.1`, in `dependencies`)
    - Updated dependency [`@graphql-mesh/json-schema@0.112.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.112.0) (from `0.110.1`, in `dependencies`)
    - Updated dependency [`@graphql-mesh/store@0.107.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.107.0) (from `0.105.1`, in `dependencies`)
    - Updated dependency [`@graphql-mesh/types@0.107.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.107.0) (from `0.105.1`, in `dependencies`)
    - Updated dependency [`@graphql-mesh/utils@0.107.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.107.0) (from `0.105.1`, in `dependencies`)

- [#4211](https://github.com/Urigo/accounter-fullstack/pull/4211) [`b4555eb`](https://github.com/Urigo/accounter-fullstack/commit/b4555eb3a98e92681046c545669f961ee7eade7d) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@graphql-mesh/config@0.111.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.111.0) (from `0.109.1`, in `dependencies`)

- [#4212](https://github.com/Urigo/accounter-fullstack/pull/4212) [`1e66aa0`](https://github.com/Urigo/accounter-fullstack/commit/1e66aa03f07f64656399d48ff76460200905fa65) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@graphql-mesh/http@0.109.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.109.0) (from `0.107.1`, in `dependencies`)

- [#4213](https://github.com/Urigo/accounter-fullstack/pull/4213) [`99659b9`](https://github.com/Urigo/accounter-fullstack/commit/99659b96fee622f019e86d2c4d05a2ff34f6e89c) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@graphql-mesh/json-schema@0.112.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.112.0) (from `0.110.1`, in `dependencies`)

- [#4214](https://github.com/Urigo/accounter-fullstack/pull/4214) [`054e1c1`](https://github.com/Urigo/accounter-fullstack/commit/054e1c13515635c0f0c3666cdaacdf80cd9b5a8d) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@graphql-mesh/runtime@0.109.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.109.0) (from `0.107.1`, in `dependencies`)

- [#4215](https://github.com/Urigo/accounter-fullstack/pull/4215) [`8293aa9`](https://github.com/Urigo/accounter-fullstack/commit/8293aa9eec6df08105b42b063d7f903bcd6f2b67) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@graphql-mesh/store@0.107.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.107.0) (from `0.105.1`, in `dependencies`)

- [#4218](https://github.com/Urigo/accounter-fullstack/pull/4218) [`76eec71`](https://github.com/Urigo/accounter-fullstack/commit/76eec7195a0b05d3d0e020d36df5fe5bdc716ad3) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@graphql-mesh/types@0.107.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.107.0) (from `0.105.1`, in `dependencies`)

- [#4219](https://github.com/Urigo/accounter-fullstack/pull/4219) [`29c8c4f`](https://github.com/Urigo/accounter-fullstack/commit/29c8c4f5e66493a8499e95b6188ec572a2585bd4) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@graphql-mesh/utils@0.107.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.107.0) (from `0.105.1`, in `dependencies`)

- [#4224](https://github.com/Urigo/accounter-fullstack/pull/4224) [`5566b76`](https://github.com/Urigo/accounter-fullstack/commit/5566b76657adf61b6306a24708d9fead83618ccd) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@graphql-mesh/config@0.111.1` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.111.1) (from `0.111.0`, in `dependencies`)
    - Updated dependency [`@graphql-mesh/http@0.109.1` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.109.1) (from `0.109.0`, in `dependencies`)
    - Updated dependency [`@graphql-mesh/json-schema@0.112.3` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.112.3) (from `0.112.0`, in `dependencies`)
    - Updated dependency [`@graphql-mesh/runtime@0.109.1` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.109.1) (from `0.109.0`, in `dependencies`)
    - Updated dependency [`@graphql-mesh/store@0.107.1` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.107.1) (from `0.107.0`, in `dependencies`)
    - Updated dependency [`@graphql-mesh/types@0.107.1` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.107.1) (from `0.107.0`, in `dependencies`)
    - Updated dependency [`@graphql-mesh/utils@0.107.1` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.107.1) (from `0.107.0`, in `dependencies`)

- [#4289](https://github.com/Urigo/accounter-fullstack/pull/4289) [`4e0a883`](https://github.com/Urigo/accounter-fullstack/commit/4e0a88388b7a4cec23636473010dcb4a54672800) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@graphql-mesh/config@0.111.1` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.111.1) (from `0.111.0`, in `dependencies`)
    - Updated dependency [`@graphql-mesh/http@0.109.1` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.109.1) (from `0.109.0`, in `dependencies`)
    - Updated dependency [`@graphql-mesh/json-schema@0.112.3` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.112.3) (from `0.112.0`, in `dependencies`)
    - Updated dependency [`@graphql-mesh/runtime@0.109.1` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.109.1) (from `0.109.0`, in `dependencies`)
    - Updated dependency [`@graphql-mesh/store@0.107.1` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.107.1) (from `0.107.0`, in `dependencies`)
    - Updated dependency [`@graphql-mesh/types@0.107.1` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.107.1) (from `0.107.0`, in `dependencies`)
    - Updated dependency [`@graphql-mesh/utils@0.107.1` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.107.1) (from `0.107.0`, in `dependencies`)

- [#4375](https://github.com/Urigo/accounter-fullstack/pull/4375) [`3650111`](https://github.com/Urigo/accounter-fullstack/commit/36501110521467d9485214011a9cfa53aad6e6fd) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@graphql-mesh/json-schema@0.112.4` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.112.4) (from `0.112.3`, in `dependencies`)

- [#4420](https://github.com/Urigo/accounter-fullstack/pull/4420) [`4afbdb9`](https://github.com/Urigo/accounter-fullstack/commit/4afbdb9617b5cb93baa3006c82e9cfad538e8541) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@graphql-mesh/json-schema@0.112.4` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.112.4) (from `0.112.3`, in `dependencies`)

## 0.8.6

### Patch Changes

- [#3281](https://github.com/Urigo/accounter-fullstack/pull/3281)
  [`917f31e`](https://github.com/Urigo/accounter-fullstack/commit/917f31e956d267704f6d74fb7f3a22d366062135)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.108.41` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.108.41)
    (from `0.108.39`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.106.39` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.106.39)
    (from `0.106.37`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.109.39` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.109.39)
    (from `0.109.38`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.106.36` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.106.36)
    (from `0.106.35`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.104.36` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.104.36)
    (from `0.104.35`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.104.26` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.104.26)
    (from `0.104.25`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.104.34` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.104.34)
    (from `0.104.33`, in `dependencies`)

- [`623ed2b`](https://github.com/Urigo/accounter-fullstack/commit/623ed2b39788764e206241a9c3a628dfec25889e)
  Thanks [@renovate[bot]](https://github.com/renovate%5Bbot%5D)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.108.42` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.108.42)
    (from `0.108.41`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.106.40` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.106.40)
    (from `0.106.39`, in `dependencies`)

- [#3333](https://github.com/Urigo/accounter-fullstack/pull/3333)
  [`a5e6d19`](https://github.com/Urigo/accounter-fullstack/commit/a5e6d19bf96173dde9097985a8df0065b9c3e499)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.108.43` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.108.43)
    (from `0.108.42`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/cross-helpers@0.4.13` ↗︎](https://www.npmjs.com/package/@graphql-mesh/cross-helpers/v/0.4.13)
    (from `0.4.12`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.106.41` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.106.41)
    (from `0.106.40`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.109.40` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.109.40)
    (from `0.109.39`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.106.37` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.106.37)
    (from `0.106.36`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.104.37` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.104.37)
    (from `0.104.36`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.104.27` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.104.27)
    (from `0.104.26`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.104.35` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.104.35)
    (from `0.104.34`, in `dependencies`)

- [#3384](https://github.com/Urigo/accounter-fullstack/pull/3384)
  [`bc2920d`](https://github.com/Urigo/accounter-fullstack/commit/bc2920d07ce3071c37ad8d3e2d733c9d8414e626)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.108.44` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.108.44)
    (from `0.108.43`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/cross-helpers@0.4.14` ↗︎](https://www.npmjs.com/package/@graphql-mesh/cross-helpers/v/0.4.14)
    (from `0.4.13`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.106.42` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.106.42)
    (from `0.106.41`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.109.41` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.109.41)
    (from `0.109.40`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.106.38` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.106.38)
    (from `0.106.37`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.104.38` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.104.38)
    (from `0.104.37`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.104.28` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.104.28)
    (from `0.104.27`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.104.36` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.104.36)
    (from `0.104.35`, in `dependencies`)

- [#3454](https://github.com/Urigo/accounter-fullstack/pull/3454)
  [`0b654ef`](https://github.com/Urigo/accounter-fullstack/commit/0b654ef08495e1632ccc75942d6a1a3142924d9f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/json-schema@0.109.42` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.109.42)
    (from `0.109.41`, in `dependencies`)

- [#3479](https://github.com/Urigo/accounter-fullstack/pull/3479)
  [`1bf66e2`](https://github.com/Urigo/accounter-fullstack/commit/1bf66e264e8ea2d3c1b75cab8097dc583205cf67)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`graphql@16.14.0` ↗︎](https://www.npmjs.com/package/graphql/v/16.14.0) (from
    `16.13.2`, in `dependencies`)

- [#3613](https://github.com/Urigo/accounter-fullstack/pull/3613)
  [`7397aad`](https://github.com/Urigo/accounter-fullstack/commit/7397aad6a9bf7d120218e6a8274a539eb1e76160)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`graphql@16.14.1` ↗︎](https://www.npmjs.com/package/graphql/v/16.14.1) (from
    `16.14.0`, in `dependencies`)

- [#3662](https://github.com/Urigo/accounter-fullstack/pull/3662)
  [`ba2ac1a`](https://github.com/Urigo/accounter-fullstack/commit/ba2ac1a6aae3bb17d8d28e37ef496367c8959481)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`graphql@16.14.2` ↗︎](https://www.npmjs.com/package/graphql/v/16.14.2) (from
    `16.14.1`, in `dependencies`)

- [#3683](https://github.com/Urigo/accounter-fullstack/pull/3683)
  [`a19aa30`](https://github.com/Urigo/accounter-fullstack/commit/a19aa3051d2971210a0cc37af71d3db6e3904c0a)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.108.45` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.108.45)
    (from `0.108.44`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.106.43` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.106.43)
    (from `0.106.42`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.109.43` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.109.43)
    (from `0.109.42`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.106.39` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.106.39)
    (from `0.106.38`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.104.39` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.104.39)
    (from `0.104.38`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.104.29` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.104.29)
    (from `0.104.28`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.104.37` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.104.37)
    (from `0.104.36`, in `dependencies`)

- [#3286](https://github.com/Urigo/accounter-fullstack/pull/3286)
  [`161c8f9`](https://github.com/Urigo/accounter-fullstack/commit/161c8f9a5bc755a488b1a14125c2c14425765e59)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - Refactor authentication logic to align with
  new Green Invoice API.

## 0.8.5

### Patch Changes

- [#3034](https://github.com/Urigo/accounter-fullstack/pull/3034)
  [`88e8bb9`](https://github.com/Urigo/accounter-fullstack/commit/88e8bb914be1965333e0b899537562c8877782a1)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.108.28` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.108.28)
    (from `0.108.26`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.106.26` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.106.26)
    (from `0.106.24`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.109.26` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.109.26)
    (from `0.109.24`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.106.25` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.106.25)
    (from `0.106.23`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.104.25` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.104.25)
    (from `0.104.23`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.104.21` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.104.21)
    (from `0.104.19`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.104.23` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.104.23)
    (from `0.104.21`, in `dependencies`)

- [#3066](https://github.com/Urigo/accounter-fullstack/pull/3066)
  [`560aaa4`](https://github.com/Urigo/accounter-fullstack/commit/560aaa4e320f71cc9a721945d3ead070c4b5cfed)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/json-schema@0.109.27` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.109.27)
    (from `0.109.26`, in `dependencies`)

- [#3121](https://github.com/Urigo/accounter-fullstack/pull/3121)
  [`992e2ed`](https://github.com/Urigo/accounter-fullstack/commit/992e2edb1507dcb64ccf07b24b7b850fe6fe815b)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`graphql@16.13.0` ↗︎](https://www.npmjs.com/package/graphql/v/16.13.0) (from
    `16.12.0`, in `dependencies`)

- [#3148](https://github.com/Urigo/accounter-fullstack/pull/3148)
  [`2265bd3`](https://github.com/Urigo/accounter-fullstack/commit/2265bd35a651989d47f1e791c8638b82f4bdeaf0)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.108.29` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.108.29)
    (from `0.108.28`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.106.27` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.106.27)
    (from `0.106.26`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.109.28` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.109.28)
    (from `0.109.27`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.106.26` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.106.26)
    (from `0.106.25`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.104.26` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.104.26)
    (from `0.104.25`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.104.22` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.104.22)
    (from `0.104.21`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.104.24` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.104.24)
    (from `0.104.23`, in `dependencies`)

- [#3166](https://github.com/Urigo/accounter-fullstack/pull/3166)
  [`26474f3`](https://github.com/Urigo/accounter-fullstack/commit/26474f32495cc9fe028476840bd3d15fee8b5143)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.108.31` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.108.31)
    (from `0.108.29`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.106.29` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.106.29)
    (from `0.106.27`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.109.30` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.109.30)
    (from `0.109.28`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.106.27` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.106.27)
    (from `0.106.26`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.104.27` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.104.27)
    (from `0.104.26`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.104.23` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.104.23)
    (from `0.104.22`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.104.25` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.104.25)
    (from `0.104.24`, in `dependencies`)
  - Updated dependency [`graphql@16.13.1` ↗︎](https://www.npmjs.com/package/graphql/v/16.13.1) (from
    `16.13.0`, in `dependencies`)

- [#3214](https://github.com/Urigo/accounter-fullstack/pull/3214)
  [`69a150b`](https://github.com/Urigo/accounter-fullstack/commit/69a150bcb25903593316b4c9d3f344b428585a72)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.108.36` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.108.36)
    (from `0.108.31`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.106.34` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.106.34)
    (from `0.106.29`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.109.35` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.109.35)
    (from `0.109.30`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.106.32` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.106.32)
    (from `0.106.27`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.104.32` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.104.32)
    (from `0.104.27`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.104.25` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.104.25)
    (from `0.104.23`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.104.30` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.104.30)
    (from `0.104.25`, in `dependencies`)

- [#3246](https://github.com/Urigo/accounter-fullstack/pull/3246)
  [`cb0dbc5`](https://github.com/Urigo/accounter-fullstack/commit/cb0dbc518e8f31a0e69180d83c444658a6ca019e)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.108.36` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.108.36)
    (from `0.108.31`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.106.34` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.106.34)
    (from `0.106.29`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.109.35` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.109.35)
    (from `0.109.30`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.106.32` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.106.32)
    (from `0.106.27`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.104.32` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.104.32)
    (from `0.104.27`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.104.25` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.104.25)
    (from `0.104.23`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.104.30` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.104.30)
    (from `0.104.25`, in `dependencies`)

- [#3247](https://github.com/Urigo/accounter-fullstack/pull/3247)
  [`43dab70`](https://github.com/Urigo/accounter-fullstack/commit/43dab70e682bd96b4e7c252a2bbda94df8f0e0ba)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.108.38` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.108.38)
    (from `0.108.36`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.106.36` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.106.36)
    (from `0.106.34`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.109.37` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.109.37)
    (from `0.109.35`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.106.34` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.106.34)
    (from `0.106.32`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.104.34` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.104.34)
    (from `0.104.32`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.104.32` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.104.32)
    (from `0.104.30`, in `dependencies`)
  - Updated dependency [`graphql@16.13.2` ↗︎](https://www.npmjs.com/package/graphql/v/16.13.2) (from
    `16.13.1`, in `dependencies`)

- [#3269](https://github.com/Urigo/accounter-fullstack/pull/3269)
  [`6ad77d5`](https://github.com/Urigo/accounter-fullstack/commit/6ad77d50d6a9b2cf93a097c593f45ef314ce58b2)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.108.39` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.108.39)
    (from `0.108.38`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.106.37` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.106.37)
    (from `0.106.36`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.109.38` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.109.38)
    (from `0.109.37`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.106.35` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.106.35)
    (from `0.106.34`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.104.35` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.104.35)
    (from `0.104.34`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.104.33` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.104.33)
    (from `0.104.32`, in `dependencies`)

- [#3038](https://github.com/Urigo/accounter-fullstack/pull/3038)
  [`4d4e60d`](https://github.com/Urigo/accounter-fullstack/commit/4d4e60dd85f6c7779c556b513e2de844615dd293)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Configurable NPM Registry in CI**: The
  GitHub Actions setup now includes a `registryUrl` input, allowing for flexible specification of
  the NPM registry during package publishing.
  - **Deterministic Dependency Installation**: The `yarn install` command in the CI workflow was
    updated to use `--frozen-lockfile`, ensuring consistent and reproducible builds by preventing
    modifications to the `yarn.lock` file.
  - **Standardized Package Metadata**: `package.json` files across several packages were updated to
    include comprehensive and consistent metadata, such as `description`, `repository` details,
    `homepage`, `bugs` URL, and `author` information.
  - **Explicit NPM Registry Configuration**: The `publishConfig` in multiple `package.json` files
    was modified to explicitly set the `registry` to `https://registry.npmjs.org`, clarifying the
    target for package publication.

- [#3270](https://github.com/Urigo/accounter-fullstack/pull/3270)
  [`1815013`](https://github.com/Urigo/accounter-fullstack/commit/181501367c4dbdeb0010296e7d418af955f4e75e)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Environment Variable Cleanup**: Removed
  hardcoded and auto-generated environment variables like DEFAULT_FINANCIAL_ENTITY_ID and Gmail
  credentials from the main configuration, promoting a cleaner and more secure setup.
  - **Configuration Loading Improvements**: Updated various packages to support loading environment
    variables from both local and parent directory files, improving flexibility across different
    environments.

## 0.8.4

### Patch Changes

- [#2895](https://github.com/Urigo/accounter-fullstack/pull/2895)
  [`7d5a8c3`](https://github.com/Urigo/accounter-fullstack/commit/7d5a8c3fb0e1bf25011b02ab6289a2fd644db811)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.108.22` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.108.22)
    (from `0.108.21`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.106.20` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.106.20)
    (from `0.106.19`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.109.21` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.109.21)
    (from `0.109.20`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.104.20` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.104.20)
    (from `0.104.19`, in `dependencies`)

- [#2899](https://github.com/Urigo/accounter-fullstack/pull/2899)
  [`d4bd2e6`](https://github.com/Urigo/accounter-fullstack/commit/d4bd2e6ad130cfea90b6e71832fdaaf74a1db5c9)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.108.23` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.108.23)
    (from `0.108.22`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.106.21` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.106.21)
    (from `0.106.20`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.109.22` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.109.22)
    (from `0.109.21`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.106.20` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.106.20)
    (from `0.106.19`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.104.21` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.104.21)
    (from `0.104.20`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.104.19` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.104.19)
    (from `0.104.18`, in `dependencies`)

- [#2928](https://github.com/Urigo/accounter-fullstack/pull/2928)
  [`afab992`](https://github.com/Urigo/accounter-fullstack/commit/afab99296e6c4d0d25cce4a04cc14b6183c21067)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.108.24` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.108.24)
    (from `0.108.23`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/cross-helpers@0.4.12` ↗︎](https://www.npmjs.com/package/@graphql-mesh/cross-helpers/v/0.4.12)
    (from `0.4.11`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.106.22` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.106.22)
    (from `0.106.21`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.109.23` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.109.23)
    (from `0.109.22`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.106.21` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.106.21)
    (from `0.106.20`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.104.22` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.104.22)
    (from `0.104.21`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.104.19` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.104.19)
    (from `0.104.18`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.104.20` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.104.20)
    (from `0.104.19`, in `dependencies`)

- [#2946](https://github.com/Urigo/accounter-fullstack/pull/2946)
  [`32fb7b4`](https://github.com/Urigo/accounter-fullstack/commit/32fb7b496fbe5a42badd5cddb8608f7e7f260cd3)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.108.26` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.108.26)
    (from `0.108.24`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.106.24` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.106.24)
    (from `0.106.22`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.109.24` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.109.24)
    (from `0.109.23`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.106.23` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.106.23)
    (from `0.106.21`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.104.23` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.104.23)
    (from `0.104.22`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.104.21` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.104.21)
    (from `0.104.20`, in `dependencies`)

## 0.8.3

### Patch Changes

- [#2765](https://github.com/Urigo/accounter-fullstack/pull/2765)
  [`cbf2717`](https://github.com/Urigo/accounter-fullstack/commit/cbf27175d72499a6f7509eecee351f4831227f12)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.108.20` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.108.20)
    (from `0.108.19`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.106.18` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.106.18)
    (from `0.106.17`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.109.19` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.109.19)
    (from `0.109.18`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.106.18` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.106.18)
    (from `0.106.17`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.104.18` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.104.18)
    (from `0.104.17`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.104.17` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.104.17)
    (from `0.104.16`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.104.17` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.104.17)
    (from `0.104.16`, in `dependencies`)

- [#2778](https://github.com/Urigo/accounter-fullstack/pull/2778)
  [`eb4e853`](https://github.com/Urigo/accounter-fullstack/commit/eb4e853581ac5cded01c5c804ee4894f9fb7dff6)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.108.21` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.108.21)
    (from `0.108.20`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/cross-helpers@0.4.11` ↗︎](https://www.npmjs.com/package/@graphql-mesh/cross-helpers/v/0.4.11)
    (from `0.4.10`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.106.19` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.106.19)
    (from `0.106.18`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.109.20` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.109.20)
    (from `0.109.19`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.106.19` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.106.19)
    (from `0.106.18`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.104.19` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.104.19)
    (from `0.104.18`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.104.18` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.104.18)
    (from `0.104.17`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.104.18` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.104.18)
    (from `0.104.17`, in `dependencies`)

- [#2789](https://github.com/Urigo/accounter-fullstack/pull/2789)
  [`c7d6f21`](https://github.com/Urigo/accounter-fullstack/commit/c7d6f21ed62658159b1323334501daca03c8d3e5)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **New GraphQL Query**: Introduced a new
  GraphQL query, `getDocumentsDownloadLinks`, to fetch document download URLs from the Green Invoice
  service.

## 0.8.2

### Patch Changes

- [#2636](https://github.com/Urigo/accounter-fullstack/pull/2636)
  [`1ae19c6`](https://github.com/Urigo/accounter-fullstack/commit/1ae19c6f8dabd995120862795284dab6e363dc79)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.108.15` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.108.15)
    (from `0.108.14`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.106.14` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.106.14)
    (from `0.106.13`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.109.15` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.109.15)
    (from `0.109.14`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.106.14` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.106.14)
    (from `0.106.13`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.104.14` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.104.14)
    (from `0.104.13`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.104.14` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.104.14)
    (from `0.104.13`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.104.14` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.104.14)
    (from `0.104.13`, in `dependencies`)

- [#2654](https://github.com/Urigo/accounter-fullstack/pull/2654)
  [`7fef068`](https://github.com/Urigo/accounter-fullstack/commit/7fef0682c7316153ae5ffde42f97ce7284dd4c9a)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`graphql@16.12.0` ↗︎](https://www.npmjs.com/package/graphql/v/16.12.0) (from
    `16.11.0`, in `dependencies`)

- [#2685](https://github.com/Urigo/accounter-fullstack/pull/2685)
  [`80402e0`](https://github.com/Urigo/accounter-fullstack/commit/80402e07198a7c6bb78aa9402df7ea4ead779411)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.108.18` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.108.18)
    (from `0.108.15`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.106.17` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.106.17)
    (from `0.106.14`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.109.17` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.109.17)
    (from `0.109.15`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.106.17` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.106.17)
    (from `0.106.14`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.104.16` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.104.16)
    (from `0.104.14`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.104.16` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.104.16)
    (from `0.104.14`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.104.16` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.104.16)
    (from `0.104.14`, in `dependencies`)

- [#2725](https://github.com/Urigo/accounter-fullstack/pull/2725)
  [`48c6d16`](https://github.com/Urigo/accounter-fullstack/commit/48c6d1624c696fc23ab82e28860bd9c290abc07d)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.108.19` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.108.19)
    (from `0.108.18`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.109.18` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.109.18)
    (from `0.109.17`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.104.17` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.104.17)
    (from `0.104.16`, in `dependencies`)

- [#2658](https://github.com/Urigo/accounter-fullstack/pull/2658)
  [`7a898a0`](https://github.com/Urigo/accounter-fullstack/commit/7a898a0ff1ee15420ab2532370a1d2f618cc86ab)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - Migrated from JSON Schema draft-07 to
  2020-12
  - Updated all type references from `definitions` to `$defs` (represented as `_DOLLAR_defs` in
    TypeScript)
  - Added client management operations (add, update, delete)
  - Enhanced JSON schema with better validation constraints and shared type definitions

- [#2649](https://github.com/Urigo/accounter-fullstack/pull/2649)
  [`15ed6f9`](https://github.com/Urigo/accounter-fullstack/commit/15ed6f982a5d288a1159ccd069fca14b35801a18)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - \* **New Charges Auto-Matcher Module**: A
  new GraphQL module `charges-matcher` has been introduced, complete with its directory structure,
  TypeScript types, and GraphQL schema definitions for single-match and auto-match functionalities.
  - **Comprehensive Documentation**: Detailed `SPEC.md`, `PROMPT_PLAN.md`, and `TODO.md` documents
    have been added, outlining the technical specification, a 17-step implementation plan, and a
    checklist for the transaction-document matching system.
  - **Core Matching Logic Implemented**: Helper functions for calculating confidence scores based on
    amount, currency, business ID, and date proximity have been implemented and thoroughly tested.
  - **Data Aggregation Providers**: Providers for aggregating multiple transactions and documents
    into single representations, including filtering, currency/business ID validation, and
    description concatenation, are now in place.
  - **Single-Match & Auto-Match Core Functions**: The core logic for finding single matches (with
    date window filtering and tie-breaking) and for processing charges for auto-matching (including
    merge direction determination and high-confidence thresholding) has been developed.
  - **Robust Testing Infrastructure**: A comprehensive testing framework, including mock factories
    and 494 passing unit and integration tests, has been established, ensuring high code coverage.
  - **GraphQL Integration**: GraphQL resolvers for `findChargeMatches` and `autoMatchCharges`
    mutations/queries have been added, and the module is registered in the main GraphQL application.
  - **Type Safety Improvement**: The `amount` type in the `DocumentSuggestionsProto` interface has
    been updated from `string` to `number` for enhanced type safety.

## 0.8.1

### Patch Changes

- [#2478](https://github.com/Urigo/accounter-fullstack/pull/2478)
  [`86e628e`](https://github.com/Urigo/accounter-fullstack/commit/86e628e40cc0d8fac239cfea2563326094013df4)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.108.11` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.108.11)
    (from `0.108.8`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.106.10` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.106.10)
    (from `0.106.7`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.109.11` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.109.11)
    (from `0.109.8`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.106.10` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.106.10)
    (from `0.106.7`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.104.10` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.104.10)
    (from `0.104.7`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.104.10` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.104.10)
    (from `0.104.7`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.104.10` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.104.10)
    (from `0.104.7`, in `dependencies`)

- [#2483](https://github.com/Urigo/accounter-fullstack/pull/2483)
  [`43760d7`](https://github.com/Urigo/accounter-fullstack/commit/43760d77cb29ea44257d37ca0bc7a97e17aa1c89)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.108.13` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.108.13)
    (from `0.108.11`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.106.12` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.106.12)
    (from `0.106.10`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.109.13` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.109.13)
    (from `0.109.11`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.106.12` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.106.12)
    (from `0.106.10`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.104.12` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.104.12)
    (from `0.104.10`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.104.12` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.104.12)
    (from `0.104.10`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.104.12` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.104.12)
    (from `0.104.10`, in `dependencies`)

- [#2518](https://github.com/Urigo/accounter-fullstack/pull/2518)
  [`e0d72c7`](https://github.com/Urigo/accounter-fullstack/commit/e0d72c7c0fac89997f9c96b0180523ac7d889b43)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.108.14` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.108.14)
    (from `0.108.13`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.106.13` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.106.13)
    (from `0.106.12`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.109.14` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.109.14)
    (from `0.109.13`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.106.13` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.106.13)
    (from `0.106.12`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.104.13` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.104.13)
    (from `0.104.12`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.104.13` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.104.13)
    (from `0.104.12`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.104.13` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.104.13)
    (from `0.104.12`, in `dependencies`)

## 0.8.0

### Minor Changes

- [#2334](https://github.com/Urigo/accounter-fullstack/pull/2334)
  [`0c6ac6c`](https://github.com/Urigo/accounter-fullstack/commit/0c6ac6c0fd8d7afe96ce26260a514ccb682e621b)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - \* **New UI for Document Generation**: A
  comprehensive new UI screen (`IssueDocumentScreen`) has been added, allowing users to create and
  configure various accounting documents (e.g., invoices, receipts) with detailed settings for
  document type, language, currency, and VAT.
  - **Real-time Document Preview**: Users can now preview generated documents (likely PDFs) directly
    within the UI before officially issuing them, powered by the `pdfjs-dist` library for
    client-side rendering.
  - **Detailed Document Configuration**: The new UI provides extensive fields for capturing client
    information, managing multiple income items (description, price, quantity, VAT), and specifying
    various payment methods with their unique details (e.g., bank, credit card, PayPal, payment
    app).
  - **GraphQL API Extension for Preview**: The backend GraphQL API has been extended with a new
    `previewGreenInvoiceDocument` mutation, enabling the client to send detailed document input and
    receive a base64-encoded PDF preview.
  - **Improved Green Invoice Integration**: New helper functions and schema updates ensure proper
    mapping of UI inputs to the Green Invoice API's complex data structures for document generation
    and preview, handling various enums and nested objects.

- [#2365](https://github.com/Urigo/accounter-fullstack/pull/2365)
  [`1be8c87`](https://github.com/Urigo/accounter-fullstack/commit/1be8c87be477204ddfc57c38d1ab8cfc66cea1a9)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - Extend and update the JSON schema

### Patch Changes

- [#2402](https://github.com/Urigo/accounter-fullstack/pull/2402)
  [`b1352c4`](https://github.com/Urigo/accounter-fullstack/commit/b1352c4190bad2d93d1be823d96ff2b53df7387a)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.108.8` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.108.8)
    (from `0.108.7`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.106.7` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.106.7)
    (from `0.106.6`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.109.8` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.109.8)
    (from `0.109.7`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.106.7` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.106.7)
    (from `0.106.6`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.104.7` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.104.7)
    (from `0.104.6`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.104.7` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.104.7)
    (from `0.104.6`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.104.7` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.104.7)
    (from `0.104.6`, in `dependencies`)

- [#2334](https://github.com/Urigo/accounter-fullstack/pull/2334)
  [`0c6ac6c`](https://github.com/Urigo/accounter-fullstack/commit/0c6ac6c0fd8d7afe96ce26260a514ccb682e621b)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **New Document Generation UI**: I've
  introduced a brand new UI screen, `IssueDocumentScreen`, that allows users to create and configure
  various accounting documents like invoices and receipts with extensive settings for document type,
  language, currency, and VAT.
  - **Real-time PDF Document Preview**: Users can now preview generated documents in real-time
    directly within the UI before issuing them, powered by the `pdfjs-dist` library for client-side
    PDF rendering.
  - **Comprehensive Document Configuration**: The new UI provides detailed configuration options,
    including fields for client information, managing multiple income items (description, price,
    quantity, VAT), and specifying various payment methods with their unique details (e.g., bank,
    credit card, PayPal, payment app).
  - **GraphQL API Extensions for Document Management**: I've extended the GraphQL API with a new
    `previewGreenInvoiceDocument` mutation for generating PDF previews and a `newDocumentInfoDraft`
    query to pre-populate document forms based on existing charge data.
  - **Enhanced Document Actions in Table View**: I've added the ability to close and re-issue
    documents directly from the documents table, providing a more streamlined workflow for managing
    document statuses.
  - **New 'With Open Documents' Filter**: A new filter, 'With Open Documents', has been added to the
    charges filter, allowing users to easily identify and manage charges that have associated open
    documents.
  - **GraphQL Query Refactoring**: I've refactored several GraphQL queries from fetching multiple
    charges (`chargesByIDs`) to fetching a single charge (`charge`), simplifying data retrieval for
    individual charge details.
  - **Database Migration for Open Documents Flag**: A new database migration introduces an
    `open_docs_flag` to the `extended_charges` view, enabling efficient filtering of charges based
    on their associated open documents.

## 0.7.4

### Patch Changes

- [#2026](https://github.com/Urigo/accounter-fullstack/pull/2026)
  [`7d70618`](https://github.com/Urigo/accounter-fullstack/commit/7d706185e337c05efd2c8cbeb3b4b919522c5336)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.108.3` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.108.3)
    (from `0.108.2`, in `dependencies`)

- [#2028](https://github.com/Urigo/accounter-fullstack/pull/2028)
  [`ed1758c`](https://github.com/Urigo/accounter-fullstack/commit/ed1758ccebf849fde17a4c6e208a6e76913aea2c)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.108.3` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.108.3)
    (from `0.108.2`, in `dependencies`)

- [#2060](https://github.com/Urigo/accounter-fullstack/pull/2060)
  [`4efa957`](https://github.com/Urigo/accounter-fullstack/commit/4efa9571e0bdb634ba77156a5c353656b814a595)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.108.4` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.108.4)
    (from `0.108.3`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.106.3` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.106.3)
    (from `0.106.2`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.109.4` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.109.4)
    (from `0.109.3`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.106.3` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.106.3)
    (from `0.106.2`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.104.3` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.104.3)
    (from `0.104.2`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.104.3` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.104.3)
    (from `0.104.2`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.104.3` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.104.3)
    (from `0.104.2`, in `dependencies`)

- [#2086](https://github.com/Urigo/accounter-fullstack/pull/2086)
  [`5308911`](https://github.com/Urigo/accounter-fullstack/commit/530891185ab33f53299fa7fc8c623104e1b1dc94)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency [`graphql@16.11.0` ↗︎](https://www.npmjs.com/package/graphql/v/16.11.0) (from
    `16.10.0`, in `dependencies`)

- [#2186](https://github.com/Urigo/accounter-fullstack/pull/2186)
  [`4797e93`](https://github.com/Urigo/accounter-fullstack/commit/4797e9366fae9393252dfdcf68b862f0991a8761)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.108.5` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.108.5)
    (from `0.108.4`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.106.4` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.106.4)
    (from `0.106.3`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.109.5` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.109.5)
    (from `0.109.4`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.106.4` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.106.4)
    (from `0.106.3`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.104.4` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.104.4)
    (from `0.104.3`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.104.4` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.104.4)
    (from `0.104.3`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.104.4` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.104.4)
    (from `0.104.3`, in `dependencies`)

- [#2218](https://github.com/Urigo/accounter-fullstack/pull/2218)
  [`2325c46`](https://github.com/Urigo/accounter-fullstack/commit/2325c467ab09cd9414f4dcf82a0646847d2dc974)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.108.6` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.108.6)
    (from `0.108.5`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.106.5` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.106.5)
    (from `0.106.4`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.109.6` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.109.6)
    (from `0.109.5`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.106.5` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.106.5)
    (from `0.106.4`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.104.5` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.104.5)
    (from `0.104.4`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.104.5` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.104.5)
    (from `0.104.4`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.104.5` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.104.5)
    (from `0.104.4`, in `dependencies`)

- [#2232](https://github.com/Urigo/accounter-fullstack/pull/2232)
  [`e69a0f8`](https://github.com/Urigo/accounter-fullstack/commit/e69a0f8fd2003bf6b834d3ca0830974110a23c8e)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.108.7` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.108.7)
    (from `0.108.6`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.106.6` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.106.6)
    (from `0.106.5`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.109.7` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.109.7)
    (from `0.109.6`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.106.6` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.106.6)
    (from `0.106.5`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.104.6` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.104.6)
    (from `0.104.5`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.104.6` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.104.6)
    (from `0.104.5`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.104.6` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.104.6)
    (from `0.104.5`, in `dependencies`)

## 0.7.3

### Patch Changes

- [#1510](https://github.com/Urigo/accounter-fullstack/pull/1510)
  [`e5acaa1`](https://github.com/Urigo/accounter-fullstack/commit/e5acaa1fd5e4bc3027d308425a235ba55d93902f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.106.13` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.106.13)
    (from `0.106.12`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.105.9` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.105.9)
    (from `0.105.8`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.108.9` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.108.9)
    (from `0.108.8`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.105.9` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.105.9)
    (from `0.105.8`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.103.9` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.103.9)
    (from `0.103.8`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.103.9` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.103.9)
    (from `0.103.8`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.103.9` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.103.9)
    (from `0.103.8`, in `dependencies`)

- [#1511](https://github.com/Urigo/accounter-fullstack/pull/1511)
  [`6afccff`](https://github.com/Urigo/accounter-fullstack/commit/6afccfff0e669c7e57ba4b7faea13d5cb6995fec)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.106.14` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.106.14)
    (from `0.106.13`, in `dependencies`)

- [#1551](https://github.com/Urigo/accounter-fullstack/pull/1551)
  [`3edcf26`](https://github.com/Urigo/accounter-fullstack/commit/3edcf268807300fe70dfe5a57f6241677768c496)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.106.15` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.106.15)
    (from `0.106.14`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.105.10` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.105.10)
    (from `0.105.9`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.108.10` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.108.10)
    (from `0.108.9`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.105.10` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.105.10)
    (from `0.105.9`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.103.10` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.103.10)
    (from `0.103.9`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.103.10` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.103.10)
    (from `0.103.9`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.103.10` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.103.10)
    (from `0.103.9`, in `dependencies`)

- [#1552](https://github.com/Urigo/accounter-fullstack/pull/1552)
  [`745dfe6`](https://github.com/Urigo/accounter-fullstack/commit/745dfe6a644ed43c6a2bb02814bb08182edbd465)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.106.16` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.106.16)
    (from `0.106.15`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.105.11` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.105.11)
    (from `0.105.10`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.105.11` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.105.11)
    (from `0.105.10`, in `dependencies`)

- [#1573](https://github.com/Urigo/accounter-fullstack/pull/1573)
  [`16d7c0a`](https://github.com/Urigo/accounter-fullstack/commit/16d7c0ab3965699cda4e9fa1b32838932d127622)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.106.17` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.106.17)
    (from `0.106.16`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.105.12` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.105.12)
    (from `0.105.11`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.108.11` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.108.11)
    (from `0.108.10`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.105.12` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.105.12)
    (from `0.105.11`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.103.11` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.103.11)
    (from `0.103.10`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.103.11` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.103.11)
    (from `0.103.10`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.103.11` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.103.11)
    (from `0.103.10`, in `dependencies`)

- [#1587](https://github.com/Urigo/accounter-fullstack/pull/1587)
  [`6d56b87`](https://github.com/Urigo/accounter-fullstack/commit/6d56b87180d569a263fc382b1614a0f27145a3ba)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/json-schema@0.108.12` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.108.12)
    (from `0.108.11`, in `dependencies`)

- [#1596](https://github.com/Urigo/accounter-fullstack/pull/1596)
  [`c845a24`](https://github.com/Urigo/accounter-fullstack/commit/c845a24450cecedf40b9e32568a5008cd0d63da9)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/json-schema@0.108.13` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.108.13)
    (from `0.108.12`, in `dependencies`)

- [#1600](https://github.com/Urigo/accounter-fullstack/pull/1600)
  [`6c9a985`](https://github.com/Urigo/accounter-fullstack/commit/6c9a98525f1423b46f90b66baea71a0c8705df72)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/json-schema@0.108.13` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.108.13)
    (from `0.108.12`, in `dependencies`)

- [#1629](https://github.com/Urigo/accounter-fullstack/pull/1629)
  [`424065e`](https://github.com/Urigo/accounter-fullstack/commit/424065ea0311f8293b3b5f00d69b0fc561e47442)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.106.18` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.106.18)
    (from `0.106.17`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.105.13` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.105.13)
    (from `0.105.12`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.108.14` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.108.14)
    (from `0.108.13`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.105.13` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.105.13)
    (from `0.105.12`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.103.12` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.103.12)
    (from `0.103.11`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.103.12` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.103.12)
    (from `0.103.11`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.103.12` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.103.12)
    (from `0.103.11`, in `dependencies`)

- [#1666](https://github.com/Urigo/accounter-fullstack/pull/1666)
  [`53d22fc`](https://github.com/Urigo/accounter-fullstack/commit/53d22fcaf5481a19c026a361931bd4df67d98f8f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/json-schema@0.108.15` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.108.15)
    (from `0.108.14`, in `dependencies`)

- [#1706](https://github.com/Urigo/accounter-fullstack/pull/1706)
  [`eaf31e9`](https://github.com/Urigo/accounter-fullstack/commit/eaf31e9cfe56ac1f2a954dc986148fcb38d1e63b)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.106.23` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.106.23)
    (from `0.106.18`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/cross-helpers@0.4.10` ↗︎](https://www.npmjs.com/package/@graphql-mesh/cross-helpers/v/0.4.10)
    (from `0.4.9`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.105.18` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.105.18)
    (from `0.105.13`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.108.20` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.108.20)
    (from `0.108.15`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.105.18` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.105.18)
    (from `0.105.13`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.103.17` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.103.17)
    (from `0.103.12`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.103.17` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.103.17)
    (from `0.103.12`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.103.17` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.103.17)
    (from `0.103.12`, in `dependencies`)

- [#1757](https://github.com/Urigo/accounter-fullstack/pull/1757)
  [`ddae74a`](https://github.com/Urigo/accounter-fullstack/commit/ddae74ac7f9911fb6b6ad2bdadb934973fcec7a9)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.106.24` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.106.24)
    (from `0.106.23`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.105.19` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.105.19)
    (from `0.105.18`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.105.19` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.105.19)
    (from `0.105.18`, in `dependencies`)

- [#1778](https://github.com/Urigo/accounter-fullstack/pull/1778)
  [`8c48509`](https://github.com/Urigo/accounter-fullstack/commit/8c48509db682ef4f928966abd98c2e01f0ce14c9)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.106.25` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.106.25)
    (from `0.106.24`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.105.20` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.105.20)
    (from `0.105.19`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.108.21` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.108.21)
    (from `0.108.20`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.105.20` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.105.20)
    (from `0.105.19`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.103.18` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.103.18)
    (from `0.103.17`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.103.18` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.103.18)
    (from `0.103.17`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.103.18` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.103.18)
    (from `0.103.17`, in `dependencies`)

- [#1786](https://github.com/Urigo/accounter-fullstack/pull/1786)
  [`59c0b6c`](https://github.com/Urigo/accounter-fullstack/commit/59c0b6cc3dd29921af7de0f601c791bbdb630148)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/http@0.105.21` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.105.21)
    (from `0.105.20`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.108.22` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.108.22)
    (from `0.108.21`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.105.21` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.105.21)
    (from `0.105.20`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.103.19` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.103.19)
    (from `0.103.18`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.103.19` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.103.19)
    (from `0.103.18`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.103.19` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.103.19)
    (from `0.103.18`, in `dependencies`)

- [#1787](https://github.com/Urigo/accounter-fullstack/pull/1787)
  [`564e868`](https://github.com/Urigo/accounter-fullstack/commit/564e868011f732d63cc725dc55014940eda99a24)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.107.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.107.0)
    (from `0.106.25`, in `dependencies`)

- [#1790](https://github.com/Urigo/accounter-fullstack/pull/1790)
  [`56a0d24`](https://github.com/Urigo/accounter-fullstack/commit/56a0d243c46ec3bf22f31c5b2ef8276e4a79ced5)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.107.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.107.0)
    (from `0.106.25`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.105.21` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.105.21)
    (from `0.105.20`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.108.22` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.108.22)
    (from `0.108.21`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.105.21` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.105.21)
    (from `0.105.20`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.103.19` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.103.19)
    (from `0.103.18`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.103.19` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.103.19)
    (from `0.103.18`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.103.19` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.103.19)
    (from `0.103.18`, in `dependencies`)

- [#1792](https://github.com/Urigo/accounter-fullstack/pull/1792)
  [`3119fcb`](https://github.com/Urigo/accounter-fullstack/commit/3119fcbbf5a10dc80574224af1cfe037e2149c1b)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.107.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.107.0)
    (from `0.106.25`, in `dependencies`)

- [#1810](https://github.com/Urigo/accounter-fullstack/pull/1810)
  [`79ef4e2`](https://github.com/Urigo/accounter-fullstack/commit/79ef4e2e2401562732be3eabf73571889bd7cd0f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.107.2` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.107.2)
    (from `0.107.0`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.105.23` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.105.23)
    (from `0.105.21`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.108.24` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.108.24)
    (from `0.108.22`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.105.23` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.105.23)
    (from `0.105.21`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.103.21` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.103.21)
    (from `0.103.19`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.103.21` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.103.21)
    (from `0.103.19`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.103.21` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.103.21)
    (from `0.103.19`, in `dependencies`)

- [#1859](https://github.com/Urigo/accounter-fullstack/pull/1859)
  [`5a66a5b`](https://github.com/Urigo/accounter-fullstack/commit/5a66a5b9b93dac30b1dc46321dfd44794a651468)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.108.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.108.0)
    (from `0.107.2`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.106.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.106.0)
    (from `0.105.23`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.109.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.109.0)
    (from `0.108.24`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.106.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.106.0)
    (from `0.105.23`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.104.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.104.0)
    (from `0.103.21`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.104.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.104.0)
    (from `0.103.21`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.104.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.104.0)
    (from `0.103.21`, in `dependencies`)

- [#1871](https://github.com/Urigo/accounter-fullstack/pull/1871)
  [`fb3fc0a`](https://github.com/Urigo/accounter-fullstack/commit/fb3fc0a1b409c088561d1aa4197221c5559f5763)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.108.1` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.108.1)
    (from `0.108.0`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.106.1` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.106.1)
    (from `0.106.0`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.109.2` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.109.2)
    (from `0.109.0`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.106.1` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.106.1)
    (from `0.106.0`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.104.1` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.104.1)
    (from `0.104.0`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.104.1` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.104.1)
    (from `0.104.0`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.104.1` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.104.1)
    (from `0.104.0`, in `dependencies`)

- [#1966](https://github.com/Urigo/accounter-fullstack/pull/1966)
  [`7c6679c`](https://github.com/Urigo/accounter-fullstack/commit/7c6679cd5843722a90abce00b1590dfa701a2689)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.108.2` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.108.2)
    (from `0.108.1`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.106.2` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.106.2)
    (from `0.106.1`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.109.3` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.109.3)
    (from `0.109.2`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.106.2` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.106.2)
    (from `0.106.1`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.104.2` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.104.2)
    (from `0.104.1`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.104.2` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.104.2)
    (from `0.104.1`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.104.2` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.104.2)
    (from `0.104.1`, in `dependencies`)

## 0.7.2

### Patch Changes

- [#1261](https://github.com/Urigo/accounter-fullstack/pull/1261)
  [`f5ae7a3`](https://github.com/Urigo/accounter-fullstack/commit/f5ae7a346d7309a7d24a04641c667de0a483aff4)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.104.7` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.104.7)
    (from `0.104.6`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.103.7` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.103.7)
    (from `0.103.6`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.106.8` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.106.8)
    (from `0.106.7`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.103.7` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.103.7)
    (from `0.103.6`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.102.6` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.102.6)
    (from `0.102.5`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.102.6` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.102.6)
    (from `0.102.5`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.102.6` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.102.6)
    (from `0.102.5`, in `dependencies`)

- [#1265](https://github.com/Urigo/accounter-fullstack/pull/1265)
  [`147de78`](https://github.com/Urigo/accounter-fullstack/commit/147de78aead9f79589c6c7a2fae5e84be6b6c545)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/json-schema@0.107.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.107.0)
    (from `0.106.8`, in `dependencies`)

- [#1279](https://github.com/Urigo/accounter-fullstack/pull/1279)
  [`a324408`](https://github.com/Urigo/accounter-fullstack/commit/a324408adc12d5dfbc76dc65765886811d56823b)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.104.8` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.104.8)
    (from `0.104.7`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/cross-helpers@0.4.7` ↗︎](https://www.npmjs.com/package/@graphql-mesh/cross-helpers/v/0.4.7)
    (from `0.4.6`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.103.8` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.103.8)
    (from `0.103.7`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.107.1` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.107.1)
    (from `0.107.0`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.103.8` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.103.8)
    (from `0.103.7`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.102.7` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.102.7)
    (from `0.102.6`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.102.7` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.102.7)
    (from `0.102.6`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.102.7` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.102.7)
    (from `0.102.6`, in `dependencies`)

- [#1292](https://github.com/Urigo/accounter-fullstack/pull/1292)
  [`f454038`](https://github.com/Urigo/accounter-fullstack/commit/f45403846f1c394cc26001534961421544fc609a)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.104.11` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.104.11)
    (from `0.104.8`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.103.11` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.103.11)
    (from `0.103.8`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.107.4` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.107.4)
    (from `0.107.1`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.103.11` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.103.11)
    (from `0.103.8`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.102.10` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.102.10)
    (from `0.102.7`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.102.10` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.102.10)
    (from `0.102.7`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.102.10` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.102.10)
    (from `0.102.7`, in `dependencies`)

- [#1311](https://github.com/Urigo/accounter-fullstack/pull/1311)
  [`09a3624`](https://github.com/Urigo/accounter-fullstack/commit/09a36248c62bd7949cc41a00222e1d3f8cc31b1e)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.104.12` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.104.12)
    (from `0.104.11`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.103.12` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.103.12)
    (from `0.103.11`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.107.5` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.107.5)
    (from `0.107.4`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.103.12` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.103.12)
    (from `0.103.11`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.102.11` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.102.11)
    (from `0.102.10`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.102.11` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.102.11)
    (from `0.102.10`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.102.11` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.102.11)
    (from `0.102.10`, in `dependencies`)

- [#1326](https://github.com/Urigo/accounter-fullstack/pull/1326)
  [`aec397d`](https://github.com/Urigo/accounter-fullstack/commit/aec397d307d403223226546e2f54dfd6cef2afb5)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.105.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.105.0)
    (from `0.104.12`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.104.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.104.0)
    (from `0.103.12`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.104.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.104.0)
    (from `0.103.12`, in `dependencies`)

- [#1340](https://github.com/Urigo/accounter-fullstack/pull/1340)
  [`840ea17`](https://github.com/Urigo/accounter-fullstack/commit/840ea175933014f51453b9c18cf965feeed9160f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.105.1` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.105.1)
    (from `0.105.0`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.104.1` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.104.1)
    (from `0.104.0`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.107.6` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.107.6)
    (from `0.107.5`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.104.1` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.104.1)
    (from `0.104.0`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.102.12` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.102.12)
    (from `0.102.11`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.102.12` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.102.12)
    (from `0.102.11`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.102.12` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.102.12)
    (from `0.102.11`, in `dependencies`)

- [#1379](https://github.com/Urigo/accounter-fullstack/pull/1379)
  [`4689ab0`](https://github.com/Urigo/accounter-fullstack/commit/4689ab0fae6cf9e009e8aff74aa46c069cfc2a7b)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.105.2` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.105.2)
    (from `0.105.1`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.104.2` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.104.2)
    (from `0.104.1`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.107.7` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.107.7)
    (from `0.107.6`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.104.2` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.104.2)
    (from `0.104.1`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.102.13` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.102.13)
    (from `0.102.12`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.102.13` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.102.13)
    (from `0.102.12`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.102.13` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.102.13)
    (from `0.102.12`, in `dependencies`)

- [#1382](https://github.com/Urigo/accounter-fullstack/pull/1382)
  [`1061c1d`](https://github.com/Urigo/accounter-fullstack/commit/1061c1dc5b38962a009857c4d328b08e1311e4db)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.105.2` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.105.2)
    (from `0.105.1`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.104.2` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.104.2)
    (from `0.104.1`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.107.7` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.107.7)
    (from `0.107.6`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.104.2` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.104.2)
    (from `0.104.1`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.102.13` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.102.13)
    (from `0.102.12`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.102.13` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.102.13)
    (from `0.102.12`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.102.13` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.102.13)
    (from `0.102.12`, in `dependencies`)

- [#1390](https://github.com/Urigo/accounter-fullstack/pull/1390)
  [`a2cd4f4`](https://github.com/Urigo/accounter-fullstack/commit/a2cd4f4925e99932a085abbe99b57f0848d31c44)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/json-schema@0.107.8` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.107.8)
    (from `0.107.7`, in `dependencies`)

- [#1395](https://github.com/Urigo/accounter-fullstack/pull/1395)
  [`1cfc0c9`](https://github.com/Urigo/accounter-fullstack/commit/1cfc0c948c77efda00b5fd1f568215574b8015a5)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.106.1` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.106.1)
    (from `0.105.2`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.105.1` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.105.1)
    (from `0.104.2`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.108.1` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.108.1)
    (from `0.107.8`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.105.1` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.105.1)
    (from `0.104.2`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.103.1` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.103.1)
    (from `0.102.13`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.103.1` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.103.1)
    (from `0.102.13`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.103.1` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.103.1)
    (from `0.102.13`, in `dependencies`)

- [#1400](https://github.com/Urigo/accounter-fullstack/pull/1400)
  [`8b29bd1`](https://github.com/Urigo/accounter-fullstack/commit/8b29bd14c51422bf17ac488bd0296c4d239d1b76)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/cross-helpers@0.4.8` ↗︎](https://www.npmjs.com/package/@graphql-mesh/cross-helpers/v/0.4.8)
    (from `0.4.7`, in `dependencies`)

- [#1410](https://github.com/Urigo/accounter-fullstack/pull/1410)
  [`a230f9b`](https://github.com/Urigo/accounter-fullstack/commit/a230f9bd6ccf545fdd031b123514cedef04b1d2a)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.106.4` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.106.4)
    (from `0.106.1`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.105.4` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.105.4)
    (from `0.105.1`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.108.4` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.108.4)
    (from `0.108.1`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.105.4` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.105.4)
    (from `0.105.1`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.103.4` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.103.4)
    (from `0.103.1`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.103.4` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.103.4)
    (from `0.103.1`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.103.4` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.103.4)
    (from `0.103.1`, in `dependencies`)

- [#1435](https://github.com/Urigo/accounter-fullstack/pull/1435)
  [`de23ce0`](https://github.com/Urigo/accounter-fullstack/commit/de23ce015297c2b1dba17f7ad6159a54fab1bd60)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.106.5` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.106.5)
    (from `0.106.4`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.105.5` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.105.5)
    (from `0.105.4`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.108.5` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.108.5)
    (from `0.108.4`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.105.5` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.105.5)
    (from `0.105.4`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.103.5` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.103.5)
    (from `0.103.4`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.103.5` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.103.5)
    (from `0.103.4`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.103.5` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.103.5)
    (from `0.103.4`, in `dependencies`)

- [#1450](https://github.com/Urigo/accounter-fullstack/pull/1450)
  [`307c69a`](https://github.com/Urigo/accounter-fullstack/commit/307c69a44df87e1b85272e11de2245927d0a5153)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.106.6` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.106.6)
    (from `0.106.5`, in `dependencies`)

- [#1455](https://github.com/Urigo/accounter-fullstack/pull/1455)
  [`58cb7ee`](https://github.com/Urigo/accounter-fullstack/commit/58cb7ee7689772081ebf23771399fecbbf4c9983)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.106.7` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.106.7)
    (from `0.106.6`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/cross-helpers@0.4.9` ↗︎](https://www.npmjs.com/package/@graphql-mesh/cross-helpers/v/0.4.9)
    (from `0.4.8`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.105.6` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.105.6)
    (from `0.105.5`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.108.6` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.108.6)
    (from `0.108.5`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.105.6` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.105.6)
    (from `0.105.5`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.103.6` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.103.6)
    (from `0.103.5`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.103.6` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.103.6)
    (from `0.103.5`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.103.6` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.103.6)
    (from `0.103.5`, in `dependencies`)

- [#1457](https://github.com/Urigo/accounter-fullstack/pull/1457)
  [`dd5facb`](https://github.com/Urigo/accounter-fullstack/commit/dd5facb1ed9186d062479b25998bfe7855f6ca1c)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.106.7` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.106.7)
    (from `0.106.6`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/cross-helpers@0.4.9` ↗︎](https://www.npmjs.com/package/@graphql-mesh/cross-helpers/v/0.4.9)
    (from `0.4.8`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.105.6` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.105.6)
    (from `0.105.5`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.108.6` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.108.6)
    (from `0.108.5`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.105.6` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.105.6)
    (from `0.105.5`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.103.6` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.103.6)
    (from `0.103.5`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.103.6` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.103.6)
    (from `0.103.5`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.103.6` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.103.6)
    (from `0.103.5`, in `dependencies`)

- [#1481](https://github.com/Urigo/accounter-fullstack/pull/1481)
  [`29ec26d`](https://github.com/Urigo/accounter-fullstack/commit/29ec26dc57abed99c7cab24f85e96909a4921aba)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.106.8` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.106.8)
    (from `0.106.7`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.105.7` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.105.7)
    (from `0.105.6`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.108.7` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.108.7)
    (from `0.108.6`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.105.7` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.105.7)
    (from `0.105.6`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.103.7` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.103.7)
    (from `0.103.6`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.103.7` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.103.7)
    (from `0.103.6`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.103.7` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.103.7)
    (from `0.103.6`, in `dependencies`)

- [#1484](https://github.com/Urigo/accounter-fullstack/pull/1484)
  [`50ea0a2`](https://github.com/Urigo/accounter-fullstack/commit/50ea0a2366a7b8f21cf5b6c26d8120dbaf067c10)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.106.9` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.106.9)
    (from `0.106.8`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.105.8` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.105.8)
    (from `0.105.7`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.108.8` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.108.8)
    (from `0.108.7`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.105.8` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.105.8)
    (from `0.105.7`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.103.8` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.103.8)
    (from `0.103.7`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.103.8` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.103.8)
    (from `0.103.7`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.103.8` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.103.8)
    (from `0.103.7`, in `dependencies`)

- [#1488](https://github.com/Urigo/accounter-fullstack/pull/1488)
  [`6581954`](https://github.com/Urigo/accounter-fullstack/commit/6581954f05f7d216c24d7fb13772d2941ca241a4)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.106.10` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.106.10)
    (from `0.106.9`, in `dependencies`)

- [#1494](https://github.com/Urigo/accounter-fullstack/pull/1494)
  [`2e3417e`](https://github.com/Urigo/accounter-fullstack/commit/2e3417e60af5372f8b30ba4a2d1265aaa2864332)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.106.12` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.106.12)
    (from `0.106.10`, in `dependencies`)

- [#1496](https://github.com/Urigo/accounter-fullstack/pull/1496)
  [`36f1255`](https://github.com/Urigo/accounter-fullstack/commit/36f12555e4f68484f247e1677dd794b2dc2fcb59)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`graphql@16.10.0` ↗︎](https://www.npmjs.com/package/graphql/v/16.10.0) (from
    `16.9.0`, in `dependencies`)

## 0.7.1

### Patch Changes

- [#1085](https://github.com/Urigo/accounter-fullstack/pull/1085)
  [`32489f3`](https://github.com/Urigo/accounter-fullstack/commit/32489f38a9bbca43b1e128f0643e3b16949a199f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/http@0.102.1` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.102.1)
    (from `0.102.0`, in `dependencies`)

- [#1093](https://github.com/Urigo/accounter-fullstack/pull/1093)
  [`a5d144a`](https://github.com/Urigo/accounter-fullstack/commit/a5d144aa5ecf63491677a13568727ce49ced5b1a)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.104.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.104.0)
    (from `0.103.1`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.103.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.103.0)
    (from `0.102.1`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.106.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.106.0)
    (from `0.105.2`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.103.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.103.0)
    (from `0.102.0`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.102.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.102.0)
    (from `0.101.0`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.102.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.102.0)
    (from `0.101.0`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.102.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.102.0)
    (from `0.101.0`, in `dependencies`)

- [#1104](https://github.com/Urigo/accounter-fullstack/pull/1104)
  [`9e659bc`](https://github.com/Urigo/accounter-fullstack/commit/9e659bcebea37b4628ede218ecc09f6a1ecc8a16)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.104.2` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.104.2)
    (from `0.104.0`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.103.2` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.103.2)
    (from `0.103.0`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.106.2` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.106.2)
    (from `0.106.0`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.103.2` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.103.2)
    (from `0.103.0`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.102.2` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.102.2)
    (from `0.102.0`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.102.2` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.102.2)
    (from `0.102.0`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.102.2` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.102.2)
    (from `0.102.0`, in `dependencies`)

- [#1119](https://github.com/Urigo/accounter-fullstack/pull/1119)
  [`e5ae050`](https://github.com/Urigo/accounter-fullstack/commit/e5ae0509ab03b8fb2df74a962b15fd19cd509d23)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.104.3` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.104.3)
    (from `0.104.2`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.103.3` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.103.3)
    (from `0.103.2`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.106.3` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.106.3)
    (from `0.106.2`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.103.3` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.103.3)
    (from `0.103.2`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.102.3` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.102.3)
    (from `0.102.2`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.102.3` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.102.3)
    (from `0.102.2`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.102.3` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.102.3)
    (from `0.102.2`, in `dependencies`)

- [#1122](https://github.com/Urigo/accounter-fullstack/pull/1122)
  [`62d2729`](https://github.com/Urigo/accounter-fullstack/commit/62d272915d75063206f53305a3bfcf8a5b6277e8)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.104.4` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.104.4)
    (from `0.104.3`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.103.4` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.103.4)
    (from `0.103.3`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.106.4` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.106.4)
    (from `0.106.3`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.103.4` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.103.4)
    (from `0.103.3`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.102.4` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.102.4)
    (from `0.102.3`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.102.4` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.102.4)
    (from `0.102.3`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.102.4` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.102.4)
    (from `0.102.3`, in `dependencies`)

- [#1132](https://github.com/Urigo/accounter-fullstack/pull/1132)
  [`f2910cf`](https://github.com/Urigo/accounter-fullstack/commit/f2910cf1862f04899641bb13b5e691e5646f83b4)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/json-schema@0.106.5` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.106.5)
    (from `0.106.4`, in `dependencies`)

- [#1145](https://github.com/Urigo/accounter-fullstack/pull/1145)
  [`b9bd839`](https://github.com/Urigo/accounter-fullstack/commit/b9bd8396bf73d77eccbf7f8681eeffebf2a5471b)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.104.5` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.104.5)
    (from `0.104.4`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.103.5` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.103.5)
    (from `0.103.4`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.106.6` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.106.6)
    (from `0.106.5`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.103.5` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.103.5)
    (from `0.103.4`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.102.5` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.102.5)
    (from `0.102.4`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.102.5` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.102.5)
    (from `0.102.4`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.102.5` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.102.5)
    (from `0.102.4`, in `dependencies`)

- [#1174](https://github.com/Urigo/accounter-fullstack/pull/1174)
  [`cd4be2b`](https://github.com/Urigo/accounter-fullstack/commit/cd4be2bb680eda1826e740e54c9a92d55accad18)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.104.6` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.104.6)
    (from `0.104.5`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.103.6` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.103.6)
    (from `0.103.5`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.103.6` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.103.6)
    (from `0.103.5`, in `dependencies`)

- [#1178](https://github.com/Urigo/accounter-fullstack/pull/1178)
  [`d67572c`](https://github.com/Urigo/accounter-fullstack/commit/d67572cbc82d7da308e7f37430c0d05ef8573915)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/json-schema@0.106.7` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.106.7)
    (from `0.106.6`, in `dependencies`)

## 0.7.0

### Minor Changes

- [#964](https://github.com/Urigo/accounter-fullstack/pull/964)
  [`537ae05`](https://github.com/Urigo/accounter-fullstack/commit/537ae057bd575f99b6344a647b5de50def53c224)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - Introduce getBankTransactions API

- [#514](https://github.com/Urigo/accounter-fullstack/pull/514)
  [`1b5ed4b`](https://github.com/Urigo/accounter-fullstack/commit/1b5ed4b87bb83d6d552caecc5f20736ae416cfb9)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - Fix GreenInvoice numeric enums handling:
  use numbers instead of underscore-prefixed strings

### Patch Changes

- [#1007](https://github.com/Urigo/accounter-fullstack/pull/1007)
  [`8fa5fa3`](https://github.com/Urigo/accounter-fullstack/commit/8fa5fa38a2e0a2dc66e7d58434b0ab0b49501e8e)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/json-schema@0.103.2` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.103.2)
    (from `0.102.7`, in `dependencies`)

- [#1008](https://github.com/Urigo/accounter-fullstack/pull/1008)
  [`e01539c`](https://github.com/Urigo/accounter-fullstack/commit/e01539c4a2e6a4df8b2c8b7e558a0c29b1f1e36e)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/http@0.100.7` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.100.7)
    (from `0.100.6`, in `dependencies`)

- [#1014](https://github.com/Urigo/accounter-fullstack/pull/1014)
  [`1aff4f0`](https://github.com/Urigo/accounter-fullstack/commit/1aff4f02f3b9f28f7f5f3b05eb87c9913ebf32da)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.101.8` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.101.8)
    (from `0.101.6`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.100.9` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.100.9)
    (from `0.100.7`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.100.8` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.100.8)
    (from `0.100.6`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.99.7` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.99.7)
    (from `0.99.5`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.99.7` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.99.7)
    (from `0.99.5`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.99.7` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.99.7)
    (from `0.99.5`, in `dependencies`)

- [#1035](https://github.com/Urigo/accounter-fullstack/pull/1035)
  [`395fa90`](https://github.com/Urigo/accounter-fullstack/commit/395fa900c3b40aab0346182abd304bf113fd4643)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/cross-helpers@0.4.5` ↗︎](https://www.npmjs.com/package/@graphql-mesh/cross-helpers/v/0.4.5)
    (from `0.4.4`, in `dependencies`)

- [#1036](https://github.com/Urigo/accounter-fullstack/pull/1036)
  [`d4342d4`](https://github.com/Urigo/accounter-fullstack/commit/d4342d4641b48a148bf8ba6ea473a44dfc4ff186)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.102.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.102.0)
    (from `0.101.8`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.101.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.101.0)
    (from `0.100.9`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.104.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.104.0)
    (from `0.103.2`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.101.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.101.0)
    (from `0.100.8`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.100.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.100.0)
    (from `0.99.7`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.100.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.100.0)
    (from `0.99.7`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.100.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.100.0)
    (from `0.99.7`, in `dependencies`)

- [#1060](https://github.com/Urigo/accounter-fullstack/pull/1060)
  [`544defb`](https://github.com/Urigo/accounter-fullstack/commit/544defb5a58aeef64c9e89beb7d470f7bd78bf06)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/cross-helpers@0.4.6` ↗︎](https://www.npmjs.com/package/@graphql-mesh/cross-helpers/v/0.4.6)
    (from `0.4.5`, in `dependencies`)

- [#1061](https://github.com/Urigo/accounter-fullstack/pull/1061)
  [`e33b9ae`](https://github.com/Urigo/accounter-fullstack/commit/e33b9ae42db7adf7e853d6f4765231352f261a55)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.103.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.103.0)
    (from `0.102.0`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.102.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.102.0)
    (from `0.101.0`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.105.1` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.105.1)
    (from `0.104.0`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.102.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.102.0)
    (from `0.101.0`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.101.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.101.0)
    (from `0.100.0`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.101.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.101.0)
    (from `0.100.0`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.101.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.101.0)
    (from `0.100.0`, in `dependencies`)

- [#1073](https://github.com/Urigo/accounter-fullstack/pull/1073)
  [`8d4658e`](https://github.com/Urigo/accounter-fullstack/commit/8d4658eff9a77e90e0e5f9b5df894fb9852684e5)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.103.1` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.103.1)
    (from `0.103.0`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.105.2` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.105.2)
    (from `0.105.1`, in `dependencies`)

- [#482](https://github.com/Urigo/accounter-fullstack/pull/482)
  [`85f6b47`](https://github.com/Urigo/accounter-fullstack/commit/85f6b471c29f7b5133cc8d40b7d185d6d3acad88)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/json-schema@0.99.2` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.99.2)
    (from `0.99.0`, in `dependencies`)

- [#487](https://github.com/Urigo/accounter-fullstack/pull/487)
  [`92a3b41`](https://github.com/Urigo/accounter-fullstack/commit/92a3b4183ae433189b96a061464beb0b9b94de92)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.99.3` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.99.3)
    (from `0.99.0`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.98.3` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.98.3) (from
    `0.98.0`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.99.4` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.99.4)
    (from `0.99.2`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.98.3` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.98.3)
    (from `0.98.0`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.97.3` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.97.3)
    (from `0.97.0`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.97.3` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.97.3)
    (from `0.97.0`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.97.3` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.97.3)
    (from `0.97.0`, in `dependencies`)

- [#496](https://github.com/Urigo/accounter-fullstack/pull/496)
  [`b56e384`](https://github.com/Urigo/accounter-fullstack/commit/b56e38483b4a2b854f94f7a519e46c0fe11b9a5f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.99.4` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.99.4)
    (from `0.99.3`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.98.4` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.98.4) (from
    `0.98.3`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.99.5` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.99.5)
    (from `0.99.4`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.98.4` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.98.4)
    (from `0.98.3`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.97.4` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.97.4)
    (from `0.97.3`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.97.4` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.97.4)
    (from `0.97.3`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.97.4` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.97.4)
    (from `0.97.3`, in `dependencies`)

- [#507](https://github.com/Urigo/accounter-fullstack/pull/507)
  [`e6ba95a`](https://github.com/Urigo/accounter-fullstack/commit/e6ba95a212fcb58f44ab183ccf209207bf35b3b6)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.99.6` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.99.6)
    (from `0.99.4`, in `dependencies`)

- [#516](https://github.com/Urigo/accounter-fullstack/pull/516)
  [`f4c917c`](https://github.com/Urigo/accounter-fullstack/commit/f4c917c7af5bf91f94a2457c0edf002db8298808)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.99.7` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.99.7)
    (from `0.99.6`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.98.6` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.98.6) (from
    `0.98.4`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.99.6` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.99.6)
    (from `0.99.5`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.98.6` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.98.6)
    (from `0.98.4`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.97.5` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.97.5)
    (from `0.97.4`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.97.5` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.97.5)
    (from `0.97.4`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.97.5` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.97.5)
    (from `0.97.4`, in `dependencies`)

- [#522](https://github.com/Urigo/accounter-fullstack/pull/522)
  [`0c0b2e2`](https://github.com/Urigo/accounter-fullstack/commit/0c0b2e24ddf9777262ced77f75f8044a0ad6990d)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.99.8` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.99.8)
    (from `0.99.7`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.98.7` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.98.7) (from
    `0.98.6`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.98.7` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.98.7)
    (from `0.98.6`, in `dependencies`)

- [#579](https://github.com/Urigo/accounter-fullstack/pull/579)
  [`d53495b`](https://github.com/Urigo/accounter-fullstack/commit/d53495b0efce17348795766b7cc88786507fe61e)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.99.9` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.99.9)
    (from `0.99.8`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.98.8` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.98.8) (from
    `0.98.7`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.98.8` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.98.8)
    (from `0.98.7`, in `dependencies`)

- [#628](https://github.com/Urigo/accounter-fullstack/pull/628)
  [`a610797`](https://github.com/Urigo/accounter-fullstack/commit/a6107970b9c6526860f862002246bd5be872db55)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.100.3` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.100.3)
    (from `0.99.9`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.99.3` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.99.3) (from
    `0.98.8`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.100.4` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.100.4)
    (from `0.99.6`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.99.3` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.99.3)
    (from `0.98.8`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.98.3` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.98.3)
    (from `0.97.5`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.98.3` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.98.3)
    (from `0.97.5`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.98.3` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.98.3)
    (from `0.97.5`, in `dependencies`)

- [#631](https://github.com/Urigo/accounter-fullstack/pull/631)
  [`b03449e`](https://github.com/Urigo/accounter-fullstack/commit/b03449ed32bbaec45975866a0b50257d0b99fb02)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/cross-helpers@0.4.2` ↗︎](https://www.npmjs.com/package/@graphql-mesh/cross-helpers/v/0.4.2)
    (from `0.4.1`, in `dependencies`)

- [#649](https://github.com/Urigo/accounter-fullstack/pull/649)
  [`a7a1ccb`](https://github.com/Urigo/accounter-fullstack/commit/a7a1ccbacb18ddc86d1de4b996900e1be3c12ad3)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.100.5` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.100.5)
    (from `0.100.3`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.99.5` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.99.5) (from
    `0.99.3`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.100.6` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.100.6)
    (from `0.100.4`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.99.5` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.99.5)
    (from `0.99.3`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.98.4` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.98.4)
    (from `0.98.3`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.98.4` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.98.4)
    (from `0.98.3`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.98.4` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.98.4)
    (from `0.98.3`, in `dependencies`)

- [#664](https://github.com/Urigo/accounter-fullstack/pull/664)
  [`ebc6252`](https://github.com/Urigo/accounter-fullstack/commit/ebc625216c68c0d5fade0cbdf7dde6bee8ee46c3)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/json-schema@0.100.10-alpha-20240602174415-2f77f99bd10ec04faef9e942cf0bfd3340b80fca` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.100.10)
    (from `0.100.11`, in `dependencies`)

- [#669](https://github.com/Urigo/accounter-fullstack/pull/669)
  [`589ec6b`](https://github.com/Urigo/accounter-fullstack/commit/589ec6bc3e987c8bc670b05b0022d59422131934)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/json-schema@0.100.7` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.100.7)
    (from `0.100.6`, in `dependencies`)

- [#695](https://github.com/Urigo/accounter-fullstack/pull/695)
  [`6a14adf`](https://github.com/Urigo/accounter-fullstack/commit/6a14adfe23c354697b082c58c1df87d1fef9f53e)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.100.6` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.100.6)
    (from `0.100.5`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.99.6` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.99.6) (from
    `0.99.5`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.100.8` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.100.8)
    (from `0.100.7`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.99.6` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.99.6)
    (from `0.99.5`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.98.5` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.98.5)
    (from `0.98.4`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.98.5` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.98.5)
    (from `0.98.4`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.98.5` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.98.5)
    (from `0.98.4`, in `dependencies`)

- [#709](https://github.com/Urigo/accounter-fullstack/pull/709)
  [`60a0845`](https://github.com/Urigo/accounter-fullstack/commit/60a0845cdf5754c182fed84e36522e9555b4e30c)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.100.7` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.100.7)
    (from `0.100.6`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/cross-helpers@0.4.3` ↗︎](https://www.npmjs.com/package/@graphql-mesh/cross-helpers/v/0.4.3)
    (from `0.4.2`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.99.7` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.99.7) (from
    `0.99.6`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.100.9` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.100.9)
    (from `0.100.8`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.99.7` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.99.7)
    (from `0.99.6`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.98.6` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.98.6)
    (from `0.98.5`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.98.6` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.98.6)
    (from `0.98.5`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.98.6` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.98.6)
    (from `0.98.5`, in `dependencies`)

- [#745](https://github.com/Urigo/accounter-fullstack/pull/745)
  [`8f16dc6`](https://github.com/Urigo/accounter-fullstack/commit/8f16dc691c5fa9b011ee59191d62ece8b7aae1b3)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.100.8` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.100.8)
    (from `0.100.7`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.99.8` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.99.8) (from
    `0.99.7`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.100.11` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.100.11)
    (from `0.100.9`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.99.8` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.99.8)
    (from `0.99.7`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.98.7` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.98.7)
    (from `0.98.6`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.98.7` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.98.7)
    (from `0.98.6`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.98.7` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.98.7)
    (from `0.98.6`, in `dependencies`)
  - Updated dependency [`graphql@16.8.2` ↗︎](https://www.npmjs.com/package/graphql/v/16.8.2) (from
    `16.8.1`, in `dependencies`)

- [#788](https://github.com/Urigo/accounter-fullstack/pull/788)
  [`d6247ce`](https://github.com/Urigo/accounter-fullstack/commit/d6247ce0657c40a941c6e86a1c3ef260a8f52cf4)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.100.9` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.100.9)
    (from `0.100.8`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.99.9` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.99.9) (from
    `0.99.8`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.100.12` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.100.12)
    (from `0.100.10-alpha-20240602174415-2f77f99bd10ec04faef9e942cf0bfd3340b80fca`, in
    `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.99.9` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.99.9)
    (from `0.99.8`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.98.8` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.98.8)
    (from `0.98.7`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.98.8` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.98.8)
    (from `0.98.7`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.98.8` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.98.8)
    (from `0.98.7`, in `dependencies`)

- [#794](https://github.com/Urigo/accounter-fullstack/pull/794)
  [`3adbc26`](https://github.com/Urigo/accounter-fullstack/commit/3adbc26730bae4f147df93481f3d875a667fcc68)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`graphql@16.9.0` ↗︎](https://www.npmjs.com/package/graphql/v/16.9.0) (from
    `16.8.2`, in `dependencies`)

- [#795](https://github.com/Urigo/accounter-fullstack/pull/795)
  [`c61694b`](https://github.com/Urigo/accounter-fullstack/commit/c61694bc859ce89ba04d1ea52629a1bc8657d070)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.100.10` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.100.10)
    (from `0.100.9`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.99.10` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.99.10)
    (from `0.99.9`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.100.13` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.100.13)
    (from `0.100.12`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.99.10` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.99.10)
    (from `0.99.9`, in `dependencies`)

- [#811](https://github.com/Urigo/accounter-fullstack/pull/811)
  [`10b4fa0`](https://github.com/Urigo/accounter-fullstack/commit/10b4fa03cd4a38fcdb4069a1c2ea42d1713c040c)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.100.11` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.100.11)
    (from `0.100.10`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.99.11` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.99.11)
    (from `0.99.10`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.99.11` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.99.11)
    (from `0.99.10`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.98.9` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.98.9)
    (from `0.98.8`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.98.9` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.98.9)
    (from `0.98.8`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.98.9` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.98.9)
    (from `0.98.8`, in `dependencies`)

- [#812](https://github.com/Urigo/accounter-fullstack/pull/812)
  [`be71797`](https://github.com/Urigo/accounter-fullstack/commit/be71797d59f358e1458d357aabd1996d3c5558ae)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/json-schema@0.101.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.101.0)
    (from `0.100.14-alpha-20240624090904-0efa06eac80c025d51493ab4732a288c1d53fac1`, in
    `dependencies`)

- [#827](https://github.com/Urigo/accounter-fullstack/pull/827)
  [`c9d0e34`](https://github.com/Urigo/accounter-fullstack/commit/c9d0e34cf45f2e4a5f4ba2c3c09e62cd9ca1c929)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.100.12` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.100.12)
    (from `0.100.11`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/cross-helpers@0.4.4` ↗︎](https://www.npmjs.com/package/@graphql-mesh/cross-helpers/v/0.4.4)
    (from `0.4.3`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.99.12` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.99.12)
    (from `0.99.11`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.101.1` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.101.1)
    (from `0.101.0`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.99.12` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.99.12)
    (from `0.99.11`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.98.10` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.98.10)
    (from `0.98.9`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.98.10` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.98.10)
    (from `0.98.9`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.98.10` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.98.10)
    (from `0.98.9`, in `dependencies`)

- [#836](https://github.com/Urigo/accounter-fullstack/pull/836)
  [`c8db25c`](https://github.com/Urigo/accounter-fullstack/commit/c8db25cc858367df457445cb37116d4f79d7541e)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/json-schema@0.101.2` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.101.2)
    (from `0.101.1`, in `dependencies`)

- [#894](https://github.com/Urigo/accounter-fullstack/pull/894)
  [`406859f`](https://github.com/Urigo/accounter-fullstack/commit/406859ff9d8edd9f7590d79acdeb9ef679dd1e89)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.101.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.101.0)
    (from `0.100.12`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.100.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.100.0)
    (from `0.99.12`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.102.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.102.0)
    (from `0.101.2`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.100.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.100.0)
    (from `0.99.12`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.99.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.99.0)
    (from `0.98.10`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.99.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.99.0)
    (from `0.98.10`, in `dependencies`)

- [#896](https://github.com/Urigo/accounter-fullstack/pull/896)
  [`12ac465`](https://github.com/Urigo/accounter-fullstack/commit/12ac4658cb9e4d4b5d023f054f5355465338218b)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/types@0.99.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.99.0)
    (from `0.98.10`, in `dependencies`)

- [#939](https://github.com/Urigo/accounter-fullstack/pull/939)
  [`695feef`](https://github.com/Urigo/accounter-fullstack/commit/695feef85cbadb487639ac951cb68a7387864e3f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.101.2` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.101.2)
    (from `0.101.0`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.100.2` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.100.2)
    (from `0.100.0`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.102.3` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.102.3)
    (from `0.102.0`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.100.2` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.100.2)
    (from `0.100.0`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.99.2` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.99.2)
    (from `0.99.0`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.99.2` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.99.2)
    (from `0.99.0`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.99.2` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.99.2)
    (from `0.99.0`, in `dependencies`)

- [#963](https://github.com/Urigo/accounter-fullstack/pull/963)
  [`745c4d5`](https://github.com/Urigo/accounter-fullstack/commit/745c4d55e7d5337722c0a858c57c7dab5ffdbf07)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.101.3` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.101.3)
    (from `0.101.2`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.100.3` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.100.3)
    (from `0.100.2`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.102.4` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.102.4)
    (from `0.102.3`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.100.3` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.100.3)
    (from `0.100.2`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.99.3` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.99.3)
    (from `0.99.2`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.99.3` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.99.3)
    (from `0.99.2`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.99.3` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.99.3)
    (from `0.99.2`, in `dependencies`)

- [#978](https://github.com/Urigo/accounter-fullstack/pull/978)
  [`dd81ccb`](https://github.com/Urigo/accounter-fullstack/commit/dd81ccb4849607ef71a4859fe5e472b5e2126dc4)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.101.4` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.101.4)
    (from `0.101.3`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.100.4` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.100.4)
    (from `0.100.3`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.102.6` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.102.6)
    (from `0.102.4`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.100.4` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.100.4)
    (from `0.100.3`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.99.4` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.99.4)
    (from `0.99.3`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.99.4` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.99.4)
    (from `0.99.3`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.99.4` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.99.4)
    (from `0.99.3`, in `dependencies`)

- [#987](https://github.com/Urigo/accounter-fullstack/pull/987)
  [`2a154e6`](https://github.com/Urigo/accounter-fullstack/commit/2a154e63486f9637b59dd12a5296e831e5379210)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.101.5` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.101.5)
    (from `0.101.4`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.100.5` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.100.5)
    (from `0.100.4`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.102.7` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.102.7)
    (from `0.102.6`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.100.5` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.100.5)
    (from `0.100.4`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/store@0.99.5` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.99.5)
    (from `0.99.4`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/types@0.99.5` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.99.5)
    (from `0.99.4`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/utils@0.99.5` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.99.5)
    (from `0.99.4`, in `dependencies`)

- [#993](https://github.com/Urigo/accounter-fullstack/pull/993)
  [`77dd3dc`](https://github.com/Urigo/accounter-fullstack/commit/77dd3dcb8160eac3ac75bb783cbc89185ff59f8b)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/config@0.101.6` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.101.6)
    (from `0.101.5`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/http@0.100.6` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.100.6)
    (from `0.100.5`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/runtime@0.100.6` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.100.6)
    (from `0.100.5`, in `dependencies`)

- [#470](https://github.com/Urigo/accounter-fullstack/pull/470)
  [`4c86678`](https://github.com/Urigo/accounter-fullstack/commit/4c866780ef1c78880f9b62854d5ab9a5eb74db95)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - Migrate accounter-toolkit into the monorepo

## 0.6.0

### Minor Changes

- [#210](https://github.com/gilgardosh/accounter-toolkit/pull/210)
  [`c84416c`](https://github.com/gilgardosh/accounter-toolkit/commit/c84416cb9c9f501b5f53b039985f5d2b24ea93c2)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - Drop support for NPM <18

## 0.5.2

### Patch Changes

- [#179](https://github.com/gilgardosh/accounter-toolkit/pull/179)
  [`5dc7844`](https://github.com/gilgardosh/accounter-toolkit/commit/5dc7844d72b4ce9bfe45402852b5858373a381e6)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Removed dependency
    [`@graphql-mesh/cli@0.87.3` ↗︎](https://www.npmjs.com/package/@graphql-mesh/cli/v/0.87.3) (from
    `dependencies`)

- [#180](https://github.com/gilgardosh/accounter-toolkit/pull/180)
  [`753a8c4`](https://github.com/gilgardosh/accounter-toolkit/commit/753a8c46436c7905b12edc4f9847da900a0b2792)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Added dependency
    [`@graphql-mesh/config@0.97.4` ↗︎](https://www.npmjs.com/package/@graphql-mesh/config/v/0.97.4)
    (to `dependencies`)
  - Added dependency
    [`@graphql-mesh/cross-helpers@0.4.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/cross-helpers/v/0.4.0)
    (to `dependencies`)
  - Added dependency
    [`@graphql-mesh/http@0.96.3` ↗︎](https://www.npmjs.com/package/@graphql-mesh/http/v/0.96.3) (to
    `dependencies`)
  - Added dependency
    [`@graphql-mesh/runtime@0.96.2` ↗︎](https://www.npmjs.com/package/@graphql-mesh/runtime/v/0.96.2)
    (to `dependencies`)
  - Added dependency
    [`@graphql-mesh/store@0.95.2` ↗︎](https://www.npmjs.com/package/@graphql-mesh/store/v/0.95.2) (to
    `dependencies`)
  - Added dependency
    [`@graphql-mesh/types@0.95.2` ↗︎](https://www.npmjs.com/package/@graphql-mesh/types/v/0.95.2) (to
    `dependencies`)
  - Added dependency
    [`@graphql-mesh/utils@0.95.2` ↗︎](https://www.npmjs.com/package/@graphql-mesh/utils/v/0.95.2) (to
    `dependencies`)
  - Removed dependency
    [`@graphql-mesh/transform-resolvers-composition@0.95.2` ↗︎](https://www.npmjs.com/package/@graphql-mesh/transform-resolvers-composition/v/0.95.2)
    (from `dependencies`)

- [#187](https://github.com/gilgardosh/accounter-toolkit/pull/187)
  [`46e0b42`](https://github.com/gilgardosh/accounter-toolkit/commit/46e0b42b2bda020601601338d1ddc79d840eb115)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`graphql@16.8.1` ↗︎](https://www.npmjs.com/package/graphql/v/16.8.1) (from
    `16.8.0`, in `dependencies`)

- [#179](https://github.com/gilgardosh/accounter-toolkit/pull/179)
  [`5dc7844`](https://github.com/gilgardosh/accounter-toolkit/commit/5dc7844d72b4ce9bfe45402852b5858373a381e6)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - Rearrange packages dependencies

- [#180](https://github.com/gilgardosh/accounter-toolkit/pull/180)
  [`753a8c4`](https://github.com/gilgardosh/accounter-toolkit/commit/753a8c46436c7905b12edc4f9847da900a0b2792)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - Fix missing dependencies for Mesh artifacts

- [#177](https://github.com/gilgardosh/accounter-toolkit/pull/177)
  [`eb0746b`](https://github.com/gilgardosh/accounter-toolkit/commit/eb0746b23cf82668dfd3a7443a09de5a9d0be37b)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - Root dependencies reorder and cleanup

## 0.5.1

### Patch Changes

- [#175](https://github.com/gilgardosh/accounter-toolkit/pull/175)
  [`44b7d77`](https://github.com/gilgardosh/accounter-toolkit/commit/44b7d77049640e6eb11497914b459ec3cf319d9e)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/cli@0.87.3` ↗︎](https://www.npmjs.com/package/@graphql-mesh/cli/v/0.87.3) (from
    `0.86.0`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.95.3` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.95.3)
    (from `0.95.0`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/transform-resolvers-composition@0.95.2` ↗︎](https://www.npmjs.com/package/@graphql-mesh/transform-resolvers-composition/v/0.95.2)
    (from `0.95.0`, in `dependencies`)
  - Updated dependency [`graphql@16.8.0` ↗︎](https://www.npmjs.com/package/graphql/v/16.8.0) (from
    `16.7.1`, in `dependencies`)

## 0.5.0

### Minor Changes

- [#155](https://github.com/gilgardosh/accounter-toolkit/pull/155)
  [`b830360`](https://github.com/gilgardosh/accounter-toolkit/commit/b83036050bae806fc6479c5f2410e98452bbab28)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - Schema minor updates: define updateExpense
  as mutation, workaround paymentTerms 0 value enum

### Patch Changes

- [#154](https://github.com/gilgardosh/accounter-toolkit/pull/154)
  [`4ef4b01`](https://github.com/gilgardosh/accounter-toolkit/commit/4ef4b01a5c455a0f00a4f42e0bca30805c75f13b)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/cli@0.85.5` ↗︎](https://www.npmjs.com/package/@graphql-mesh/cli/v/0.85.5) (from
    `0.85.1`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.94.8` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.94.8)
    (from `0.94.6`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/transform-resolvers-composition@0.94.5` ↗︎](https://www.npmjs.com/package/@graphql-mesh/transform-resolvers-composition/v/0.94.5)
    (from `0.94.3`, in `dependencies`)

- [#159](https://github.com/gilgardosh/accounter-toolkit/pull/159)
  [`651b366`](https://github.com/gilgardosh/accounter-toolkit/commit/651b366adcc284d8459cbc7f91c90bbf9c51c44b)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/cli@0.85.6-alpha-20230726100518-2fdb88ed0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/cli/v/0.85.6)
    (from `0.85.5`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.94.9-alpha-20230726100518-2fdb88ed0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.94.9)
    (from `0.94.8`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/transform-resolvers-composition@0.94.6-alpha-20230726100518-2fdb88ed0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/transform-resolvers-composition/v/0.94.6)
    (from `0.94.5`, in `dependencies`)

- [#163](https://github.com/gilgardosh/accounter-toolkit/pull/163)
  [`b59d94f`](https://github.com/gilgardosh/accounter-toolkit/commit/b59d94fd07dc57063b0661d74da894954e0bc684)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/cli@0.86.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/cli/v/0.86.0) (from
    `0.85.6-alpha-20230726100518-2fdb88ed0`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.95.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.95.0)
    (from `0.94.9-alpha-20230726100518-2fdb88ed0`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/transform-resolvers-composition@0.95.0` ↗︎](https://www.npmjs.com/package/@graphql-mesh/transform-resolvers-composition/v/0.95.0)
    (from `0.94.6-alpha-20230726100518-2fdb88ed0`, in `dependencies`)

- [#159](https://github.com/gilgardosh/accounter-toolkit/pull/159)
  [`651b366`](https://github.com/gilgardosh/accounter-toolkit/commit/651b366adcc284d8459cbc7f91c90bbf9c51c44b)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - Fix Mesh enums 0-value bug

## 0.4.0

### Minor Changes

- [#151](https://github.com/gilgardosh/accounter-toolkit/pull/151)
  [`5d90460`](https://github.com/gilgardosh/accounter-toolkit/commit/5d90460d610113c48d7461eea73a8e5e23e02edc)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - Introduce searchDocuments endpoint to SDK

### Patch Changes

- [#151](https://github.com/gilgardosh/accounter-toolkit/pull/151)
  [`5d90460`](https://github.com/gilgardosh/accounter-toolkit/commit/5d90460d610113c48d7461eea73a8e5e23e02edc)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/cli@0.85.1` ↗︎](https://www.npmjs.com/package/@graphql-mesh/cli/v/0.85.1) (from
    `0.82.25`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.94.6` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.94.6)
    (from `0.37.18`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/transform-resolvers-composition@0.94.3` ↗︎](https://www.npmjs.com/package/@graphql-mesh/transform-resolvers-composition/v/0.94.3)
    (from `0.13.15`, in `dependencies`)
  - Updated dependency [`graphql@16.7.1` ↗︎](https://www.npmjs.com/package/graphql/v/16.7.1) (from
    `16.6.0`, in `dependencies`)

- [#151](https://github.com/gilgardosh/accounter-toolkit/pull/151)
  [`5d90460`](https://github.com/gilgardosh/accounter-toolkit/commit/5d90460d610113c48d7461eea73a8e5e23e02edc)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - Dependency upgrades

## 0.3.0

### Minor Changes

- [#113](https://github.com/gilgardosh/accounter-toolkit/pull/113)
  [`88871c9`](https://github.com/gilgardosh/accounter-toolkit/commit/88871c928457a136c3fcf255c78f216cc4f7d08d)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - Adjust to build as ES module. Enhance Mesh
  build configuration

### Patch Changes

- [#113](https://github.com/gilgardosh/accounter-toolkit/pull/113)
  [`88871c9`](https://github.com/gilgardosh/accounter-toolkit/commit/88871c928457a136c3fcf255c78f216cc4f7d08d)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - minor build enhancements

## 0.2.0

### Minor Changes

- [#100](https://github.com/gilgardosh/accounter-toolkit/pull/100)
  [`e5a62eb`](https://github.com/gilgardosh/accounter-toolkit/commit/e5a62eb08312845c88d0ac7c35e25795aab6f36f)
  Thanks [@ardatan](https://github.com/ardatan)! - ESM compatability fix

### Patch Changes

- [#114](https://github.com/gilgardosh/accounter-toolkit/pull/114)
  [`3faf888`](https://github.com/gilgardosh/accounter-toolkit/commit/3faf8888ef6921878c086490d6dd517e0d5230d3)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/cli@0.82.25` ↗︎](https://www.npmjs.com/package/@graphql-mesh/cli/v/0.82.25) (from
    `0.80.1`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.37.18` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.37.18)
    (from `0.35.37`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/transform-resolvers-composition@0.13.15` ↗︎](https://www.npmjs.com/package/@graphql-mesh/transform-resolvers-composition/v/0.13.15)
    (from `0.12.110`, in `dependencies`)

- [#102](https://github.com/gilgardosh/accounter-toolkit/pull/102)
  [`ae5b4f8`](https://github.com/gilgardosh/accounter-toolkit/commit/ae5b4f81e1d78caa4b18d226f835130e753f80f0)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - ESLint fixes

- [#99](https://github.com/gilgardosh/accounter-toolkit/pull/99)
  [`e885781`](https://github.com/gilgardosh/accounter-toolkit/commit/e88578101745c3495127c084f6e616c834e8807a)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - Make Expense fields over draft response
  optional

## 0.1.0

### Minor Changes

- [#97](https://github.com/gilgardosh/accounter-toolkit/pull/97)
  [`685e751`](https://github.com/gilgardosh/accounter-toolkit/commit/685e751eabfc584ddf0d96c96ee1203a3a5f84b5)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - ESM compatibility

### Patch Changes

- [#97](https://github.com/gilgardosh/accounter-toolkit/pull/97)
  [`685e751`](https://github.com/gilgardosh/accounter-toolkit/commit/685e751eabfc584ddf0d96c96ee1203a3a5f84b5)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/cli@0.80.1` ↗︎](https://www.npmjs.com/package/@graphql-mesh/cli/v/0.80.1) (from
    `0.79.3`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.35.37` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.35.37)
    (from `0.35.33`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/transform-resolvers-composition@0.12.110` ↗︎](https://www.npmjs.com/package/@graphql-mesh/transform-resolvers-composition/v/0.12.110)
    (from `0.12.108`, in `dependencies`)

## 0.0.2

### Patch Changes

- [#61](https://github.com/gilgardosh/accounter-toolkit/pull/61)
  [`ba890e5`](https://github.com/gilgardosh/accounter-toolkit/commit/ba890e535002ac793e6cc0b1dd992bb790af67d3)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/cli@0.78.12` ↗︎](https://www.npmjs.com/package/@graphql-mesh/cli/v/0.78.12) (from
    `0.78.10`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.35.11` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.35.11)
    (from `0.35.10`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/transform-resolvers-composition@0.12.89` ↗︎](https://www.npmjs.com/package/@graphql-mesh/transform-resolvers-composition/v/0.12.89)
    (from `0.12.88`, in `dependencies`)

- [#80](https://github.com/gilgardosh/accounter-toolkit/pull/80)
  [`d8590e4`](https://github.com/gilgardosh/accounter-toolkit/commit/d8590e473881e7bd33817d2ee2fdb67141599373)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/cli@0.78.33` ↗︎](https://www.npmjs.com/package/@graphql-mesh/cli/v/0.78.33) (from
    `0.78.25`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.35.25` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.35.25)
    (from `0.35.19`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/transform-resolvers-composition@0.12.101` ↗︎](https://www.npmjs.com/package/@graphql-mesh/transform-resolvers-composition/v/0.12.101)
    (from `0.12.95`, in `dependencies`)

- [#89](https://github.com/gilgardosh/accounter-toolkit/pull/89)
  [`208d13f`](https://github.com/gilgardosh/accounter-toolkit/commit/208d13fe26273f6ef80bfbc1a62528e06c59cd68)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@graphql-mesh/cli@0.79.3` ↗︎](https://www.npmjs.com/package/@graphql-mesh/cli/v/0.79.3) (from
    `0.78.33`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/json-schema@0.35.33` ↗︎](https://www.npmjs.com/package/@graphql-mesh/json-schema/v/0.35.33)
    (from `0.35.25`, in `dependencies`)
  - Updated dependency
    [`@graphql-mesh/transform-resolvers-composition@0.12.108` ↗︎](https://www.npmjs.com/package/@graphql-mesh/transform-resolvers-composition/v/0.12.108)
    (from `0.12.101`, in `dependencies`)

- [#90](https://github.com/gilgardosh/accounter-toolkit/pull/90)
  [`800deaf`](https://github.com/gilgardosh/accounter-toolkit/commit/800deaf0c7ebc5d2450510791eda39f89c7b4df8)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - Minor schema fixes

- [#64](https://github.com/gilgardosh/accounter-toolkit/pull/64)
  [`aa8acb3`](https://github.com/gilgardosh/accounter-toolkit/commit/aa8acb39ed2d21336fcfe45b1b229975ee9d722b)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - Internal structure minor enhancement

## 0.0.1

### Patch Changes

- [`f2916bc`](https://github.com/gilgardosh/accounter-toolkit/commit/f2916bc3a20aa6028845dd068506b62e319d9546)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - First publish
