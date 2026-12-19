# @accounter-toolkit/israeli-vat-scraper

## 0.2.0

### Minor Changes

- [#5360](https://github.com/Urigo/accounter-fullstack/pull/5360) [`ae18459`](https://github.com/Urigo/accounter-fullstack/commit/ae18459c7351fde06649b65c419b583a51bbcb68) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The scraper now drives the VAT site with Playwright instead of Puppeteer. The public API is
  unchanged: `vatScraper(credentials?, userConfig?)`, `Config`, `Report` and `UserCredentials` keep
  their shapes, and `visibleBrowser` still switches between a headed and a headless browser. The
  scraper needs Playwright's Chromium instead of Puppeteer's Chrome, so run
  `playwright install chromium` in the environment that runs the scraper. Browsers that a failed
  login, navigation or records scrape used to leave running are now closed.

### Patch Changes

- [#4643](https://github.com/Urigo/accounter-fullstack/pull/4643) [`0cec65f`](https://github.com/Urigo/accounter-fullstack/commit/0cec65f89583a24fd86ff49c884b555a51e6866a) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`puppeteer@25.13.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.13.0) (from `25.12.0`, in `dependencies`)

- [#4684](https://github.com/Urigo/accounter-fullstack/pull/4684) [`8a9c5be`](https://github.com/Urigo/accounter-fullstack/commit/8a9c5be6042af604d8ca8058aa1a0b0965579cfc) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`puppeteer@25.14.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.14.0) (from `25.13.0`, in `dependencies`)

- [#4723](https://github.com/Urigo/accounter-fullstack/pull/4723) [`35a00dd`](https://github.com/Urigo/accounter-fullstack/commit/35a00dd2b79ef43c684be0dcb74fb8a80b88320e) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`puppeteer@25.14.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.14.0) (from `25.13.0`, in `dependencies`)

- [#4763](https://github.com/Urigo/accounter-fullstack/pull/4763) [`d4f979f`](https://github.com/Urigo/accounter-fullstack/commit/d4f979ff3ea72e7508db7801d3e74d9dccb6bbf9) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`puppeteer@25.15.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.15.0) (from `25.14.0`, in `dependencies`)

- [#4771](https://github.com/Urigo/accounter-fullstack/pull/4771) [`b13ce9c`](https://github.com/Urigo/accounter-fullstack/commit/b13ce9c11b690909367418625e2307421bae54f2) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`puppeteer@25.16.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.16.0) (from `25.15.0`, in `dependencies`)

- [#4772](https://github.com/Urigo/accounter-fullstack/pull/4772) [`593ec81`](https://github.com/Urigo/accounter-fullstack/commit/593ec810870358bee0d9d0b5806e03bd32ee735b) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`puppeteer@25.16.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.16.0) (from `25.15.0`, in `dependencies`)

- [#4773](https://github.com/Urigo/accounter-fullstack/pull/4773) [`f92ab61`](https://github.com/Urigo/accounter-fullstack/commit/f92ab612b56409ed71d733e888b62838b5300fbf) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`puppeteer@25.16.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.16.0) (from `25.15.0`, in `dependencies`)

- [#4780](https://github.com/Urigo/accounter-fullstack/pull/4780) [`793503f`](https://github.com/Urigo/accounter-fullstack/commit/793503fb68471a79873c86f572509f783230935f) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`puppeteer@25.15.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.15.0) (from `25.14.0`, in `dependencies`)

- [#4792](https://github.com/Urigo/accounter-fullstack/pull/4792) [`5e77e66`](https://github.com/Urigo/accounter-fullstack/commit/5e77e66344233868d7db934346ef4f91bd67197b) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`puppeteer@25.16.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.16.0) (from `25.15.0`, in `dependencies`)

- [#4943](https://github.com/Urigo/accounter-fullstack/pull/4943) [`3c5bd29`](https://github.com/Urigo/accounter-fullstack/commit/3c5bd29c2e306f5b6da18056c5894fb669a70b2e) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`puppeteer@25.17.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.17.0) (from `25.16.0`, in `dependencies`)

- [#5037](https://github.com/Urigo/accounter-fullstack/pull/5037) [`602e4af`](https://github.com/Urigo/accounter-fullstack/commit/602e4af6640dad5ff0d2e56ab7e38669db440cb8) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`puppeteer@25.18.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.18.0) (from `25.17.0`, in `dependencies`)

- [#5111](https://github.com/Urigo/accounter-fullstack/pull/5111) [`eae42de`](https://github.com/Urigo/accounter-fullstack/commit/eae42de930fa83503321b4249e3de71e9ef7824f) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`puppeteer@25.18.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.18.1) (from `25.18.0`, in `dependencies`)

- [#5202](https://github.com/Urigo/accounter-fullstack/pull/5202) [`bc48bf2`](https://github.com/Urigo/accounter-fullstack/commit/bc48bf2c96e304e545707525904f17a0673785d0) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`puppeteer@25.19.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.19.0) (from `25.18.1`, in `dependencies`)

- [#5360](https://github.com/Urigo/accounter-fullstack/pull/5360) [`ae18459`](https://github.com/Urigo/accounter-fullstack/commit/ae18459c7351fde06649b65c419b583a51bbcb68) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Added dependency [`playwright@1.65.1` ↗︎](https://www.npmjs.com/package/playwright/v/1.65.1) (to `dependencies`)
    - Removed dependency [`puppeteer@25.19.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.19.0) (from `dependencies`)

- [#5577](https://github.com/Urigo/accounter-fullstack/pull/5577) [`baf12c2`](https://github.com/Urigo/accounter-fullstack/commit/baf12c2a6014ebae59ed1d92304098c44d2ea065) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`playwright@1.66.0` ↗︎](https://www.npmjs.com/package/playwright/v/1.66.0) (from `1.65.1`, in `dependencies`)

- [#4994](https://github.com/Urigo/accounter-fullstack/pull/4994) [`79fc048`](https://github.com/Urigo/accounter-fullstack/commit/79fc0480cafeddbd9a0e7dd6d2f3e9611fabdc23) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Each scraper now documents its environment variables in a `.env.template`: new templates for the
  etana, etherscan and kraken scrapers (their READMEs point at them instead of inline blocks), a
  described template for the VAT scraper, and a new modern-poalim-scraper template holding the bank
  credentials its `src/test` dev scripts read (moved out of the root template, plus the missing
  `OTSAR_HAHAYAL_*`). A repo-wide test now fails when any template lists a variable no code reads.

## 0.1.13

### Patch Changes

- [#3738](https://github.com/Urigo/accounter-fullstack/pull/3738) [`670f7cc`](https://github.com/Urigo/accounter-fullstack/commit/670f7cc2bd58c04da5dd151e4878382916700a8e) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`puppeteer@25.2.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.2.0) (from `25.1.0`, in `dependencies`)

- [#3762](https://github.com/Urigo/accounter-fullstack/pull/3762) [`50ca939`](https://github.com/Urigo/accounter-fullstack/commit/50ca939661d9eb5b31e134c54d12015e524fac1c) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`puppeteer@25.2.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.2.0) (from `25.1.0`, in `dependencies`)

- [#3768](https://github.com/Urigo/accounter-fullstack/pull/3768) [`7a7dc71`](https://github.com/Urigo/accounter-fullstack/commit/7a7dc71ba2dc9a660f150340f2352704d571f367) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`puppeteer@25.2.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.2.1) (from `25.2.0`, in `dependencies`)

- [#3821](https://github.com/Urigo/accounter-fullstack/pull/3821) [`fd69847`](https://github.com/Urigo/accounter-fullstack/commit/fd698477f09c7bbf245bcb011afc359f47521da3) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`puppeteer@25.3.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.3.0) (from `25.2.1`, in `dependencies`)

- [#4056](https://github.com/Urigo/accounter-fullstack/pull/4056) [`568beb7`](https://github.com/Urigo/accounter-fullstack/commit/568beb7c49949f553c9e6cce54ab248123ba86b3) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`puppeteer@25.4.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.4.0) (from `25.3.0`, in `dependencies`)

- [#4120](https://github.com/Urigo/accounter-fullstack/pull/4120) [`73316d3`](https://github.com/Urigo/accounter-fullstack/commit/73316d3a7704b22a493d5357097a283baf3567ea) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`puppeteer@25.5.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.5.0) (from `25.4.0`, in `dependencies`)

- [#4125](https://github.com/Urigo/accounter-fullstack/pull/4125) [`9571ea2`](https://github.com/Urigo/accounter-fullstack/commit/9571ea22c35a030112b2631a8a4e2c0c212098fa) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`puppeteer@25.5.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.5.0) (from `25.4.0`, in `dependencies`)

- [#4185](https://github.com/Urigo/accounter-fullstack/pull/4185) [`75b5f17`](https://github.com/Urigo/accounter-fullstack/commit/75b5f17f1d642d2ac8f97d62f7e7d1cbb20cda24) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`puppeteer@25.6.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.6.0) (from `25.5.0`, in `dependencies`)

- [#4207](https://github.com/Urigo/accounter-fullstack/pull/4207) [`87e374e`](https://github.com/Urigo/accounter-fullstack/commit/87e374e340733845f3c6ff9616f2a475d390788d) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`puppeteer@25.7.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.7.0) (from `25.6.0`, in `dependencies`)

- [#4209](https://github.com/Urigo/accounter-fullstack/pull/4209) [`34d4c12`](https://github.com/Urigo/accounter-fullstack/commit/34d4c126f017b92d02b56de4b473f3075baa1996) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`puppeteer@25.7.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.7.0) (from `25.6.0`, in `dependencies`)

- [#4230](https://github.com/Urigo/accounter-fullstack/pull/4230) [`a6291cb`](https://github.com/Urigo/accounter-fullstack/commit/a6291cbc20de9a52d0a8c4fc7cca8bd1e9f15bdf) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`puppeteer@25.8.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.8.0) (from `25.7.0`, in `dependencies`)

- [#4253](https://github.com/Urigo/accounter-fullstack/pull/4253) [`223a6f6`](https://github.com/Urigo/accounter-fullstack/commit/223a6f6ee9c10ff5fd1bd514d0bed0fb5d3a78c5) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`puppeteer@25.8.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.8.0) (from `25.7.0`, in `dependencies`)

- [#4285](https://github.com/Urigo/accounter-fullstack/pull/4285) [`066ed03`](https://github.com/Urigo/accounter-fullstack/commit/066ed034de845025e11a7cdfcd25b829258353c2) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`puppeteer@25.9.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.9.0) (from `25.8.0`, in `dependencies`)

- [#4289](https://github.com/Urigo/accounter-fullstack/pull/4289) [`4e0a883`](https://github.com/Urigo/accounter-fullstack/commit/4e0a88388b7a4cec23636473010dcb4a54672800) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`puppeteer@25.9.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.9.0) (from `25.8.0`, in `dependencies`)

- [#4373](https://github.com/Urigo/accounter-fullstack/pull/4373) [`b2f2bbd`](https://github.com/Urigo/accounter-fullstack/commit/b2f2bbd1424bc0b8a92e057f7a2b365ff733063a) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`puppeteer@25.10.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.10.0) (from `25.9.0`, in `dependencies`)

- [#4420](https://github.com/Urigo/accounter-fullstack/pull/4420) [`4afbdb9`](https://github.com/Urigo/accounter-fullstack/commit/4afbdb9617b5cb93baa3006c82e9cfad538e8541) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`puppeteer@25.10.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.10.0) (from `25.9.0`, in `dependencies`)

- [#4466](https://github.com/Urigo/accounter-fullstack/pull/4466) [`201bf79`](https://github.com/Urigo/accounter-fullstack/commit/201bf790182e97db713dcacdf29ed6306c970046) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`puppeteer@25.11.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.11.0) (from `25.10.0`, in `dependencies`)

- [#4470](https://github.com/Urigo/accounter-fullstack/pull/4470) [`0790e5c`](https://github.com/Urigo/accounter-fullstack/commit/0790e5cf945afc3cb71a954b17196c0f6cc77807) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`puppeteer@25.11.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.11.0) (from `25.10.0`, in `dependencies`)

- [#4503](https://github.com/Urigo/accounter-fullstack/pull/4503) [`6dc346b`](https://github.com/Urigo/accounter-fullstack/commit/6dc346bee5790ba18dd5e3fe295f59a7a3435874) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`puppeteer@25.11.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.11.0) (from `25.10.0`, in `dependencies`)

- [#4538](https://github.com/Urigo/accounter-fullstack/pull/4538) [`2addf91`](https://github.com/Urigo/accounter-fullstack/commit/2addf91beada7816dca4adaefed8a5c6a7003df8) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`puppeteer@25.12.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.12.0) (from `25.11.0`, in `dependencies`)

## 0.1.12

### Patch Changes

- [#3334](https://github.com/Urigo/accounter-fullstack/pull/3334)
  [`a92aeb2`](https://github.com/Urigo/accounter-fullstack/commit/a92aeb20551558fc2e32d9ac427e47eab52ddb52)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.42.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.42.0)
    (from `24.40.0`, in `dependencies`)

- [#3405](https://github.com/Urigo/accounter-fullstack/pull/3405)
  [`bf0fd92`](https://github.com/Urigo/accounter-fullstack/commit/bf0fd92eaa17e9796afbd224a0f79ab8b3601bfa)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`ajv@8.20.0` ↗︎](https://www.npmjs.com/package/ajv/v/8.20.0) (from `8.18.0`,
    in `dependencies`)

- [#3473](https://github.com/Urigo/accounter-fullstack/pull/3473)
  [`e76cee0`](https://github.com/Urigo/accounter-fullstack/commit/e76cee0916c6a9f6cc445d228642bc3caf767f86)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.43.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.43.0)
    (from `24.42.0`, in `dependencies`)

- [#3517](https://github.com/Urigo/accounter-fullstack/pull/3517)
  [`771084b`](https://github.com/Urigo/accounter-fullstack/commit/771084ba04be2aa0cf42904ab5591534b60af680)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.43.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.43.1)
    (from `24.43.0`, in `dependencies`)

- [#3540](https://github.com/Urigo/accounter-fullstack/pull/3540)
  [`b7634ad`](https://github.com/Urigo/accounter-fullstack/commit/b7634ad71fa879662cbcbc2ccca796016dc3f8e1)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@25.0.2` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.0.2)
    (from `24.43.1`, in `dependencies`)

- [#3553](https://github.com/Urigo/accounter-fullstack/pull/3553)
  [`ae5aa31`](https://github.com/Urigo/accounter-fullstack/commit/ae5aa311e4beb3d5b9ded7a0c0fadaf00b796e2e)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@25.0.4` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.0.4)
    (from `25.0.2`, in `dependencies`)

- [#3594](https://github.com/Urigo/accounter-fullstack/pull/3594)
  [`f7a8d24`](https://github.com/Urigo/accounter-fullstack/commit/f7a8d244660fb59627da16b90ef2263fa8aa7718)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@25.1.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.1.0)
    (from `25.0.4`, in `dependencies`)

- [#3749](https://github.com/Urigo/accounter-fullstack/pull/3749)
  [`64119ef`](https://github.com/Urigo/accounter-fullstack/commit/64119ef336f825399c7cf46bdc33e3f7ae1009dd)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@25.2.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.2.0)
    (from `25.1.0`, in `dependencies`)

## 0.1.11

### Patch Changes

- [#2959](https://github.com/Urigo/accounter-fullstack/pull/2959)
  [`e537756`](https://github.com/Urigo/accounter-fullstack/commit/e53775641982f103baa9f02a250d2a05b36acd8f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.36.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.36.0)
    (from `24.35.0`, in `dependencies`)

- [#2982](https://github.com/Urigo/accounter-fullstack/pull/2982)
  [`859a42a`](https://github.com/Urigo/accounter-fullstack/commit/859a42a4fd67574f9c45d5f721f83e2df93b921e)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency [`puppeteer@24.37.2` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.37.2)
    (from `24.37.0`, in `dependencies`)

- [#2988](https://github.com/Urigo/accounter-fullstack/pull/2988)
  [`3c2df4f`](https://github.com/Urigo/accounter-fullstack/commit/3c2df4f4cb79ec90fc5cfe372f7cede5e56f27e7)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.36.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.36.1)
    (from `24.36.0`, in `dependencies`)

- [#2999](https://github.com/Urigo/accounter-fullstack/pull/2999)
  [`1f9675e`](https://github.com/Urigo/accounter-fullstack/commit/1f9675e5ae7e516770b7a052a79bbcfcd758b748)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency [`puppeteer@24.36.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.36.1)
    (from `24.36.0`, in `dependencies`)

- [#3006](https://github.com/Urigo/accounter-fullstack/pull/3006)
  [`65a1eb6`](https://github.com/Urigo/accounter-fullstack/commit/65a1eb649dc9271a4fbd0a135eae98fd21474243)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.37.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.37.0)
    (from `24.36.1`, in `dependencies`)

- [#3025](https://github.com/Urigo/accounter-fullstack/pull/3025)
  [`0b5b2ea`](https://github.com/Urigo/accounter-fullstack/commit/0b5b2ea65abe31286a97615a46cad149da72f235)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.37.2` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.37.2)
    (from `24.37.0`, in `dependencies`)

- [#3034](https://github.com/Urigo/accounter-fullstack/pull/3034)
  [`88e8bb9`](https://github.com/Urigo/accounter-fullstack/commit/88e8bb914be1965333e0b899537562c8877782a1)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.37.3` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.37.3)
    (from `24.37.2`, in `dependencies`)

- [#3043](https://github.com/Urigo/accounter-fullstack/pull/3043)
  [`366e395`](https://github.com/Urigo/accounter-fullstack/commit/366e395cbb9638348e04dc268cc0eaf0e06e0c85)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`ajv@8.18.0` ↗︎](https://www.npmjs.com/package/ajv/v/8.18.0) (from `8.17.1`,
    in `dependencies`)

- [#3066](https://github.com/Urigo/accounter-fullstack/pull/3066)
  [`560aaa4`](https://github.com/Urigo/accounter-fullstack/commit/560aaa4e320f71cc9a721945d3ead070c4b5cfed)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.37.5` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.37.5)
    (from `24.37.3`, in `dependencies`)

- [#3158](https://github.com/Urigo/accounter-fullstack/pull/3158)
  [`494cf3f`](https://github.com/Urigo/accounter-fullstack/commit/494cf3f49c62f76de9f95dbec9b606fac2daa01f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.38.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.38.0)
    (from `24.37.5`, in `dependencies`)

- [#3188](https://github.com/Urigo/accounter-fullstack/pull/3188)
  [`0e5f15c`](https://github.com/Urigo/accounter-fullstack/commit/0e5f15cca0258136adbc66f3552169b269e70422)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.39.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.39.0)
    (from `24.38.0`, in `dependencies`)

- [#3207](https://github.com/Urigo/accounter-fullstack/pull/3207)
  [`556b274`](https://github.com/Urigo/accounter-fullstack/commit/556b274ac6f4ed6481c22646505d86ff4760e5a6)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.39.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.39.1)
    (from `24.39.0`, in `dependencies`)

- [#3229](https://github.com/Urigo/accounter-fullstack/pull/3229)
  [`ac3fcb6`](https://github.com/Urigo/accounter-fullstack/commit/ac3fcb6c14332669fa11fce514cc5ec720c88dc1)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.40.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.40.0)
    (from `24.39.1`, in `dependencies`)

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

## 0.1.10

### Patch Changes

- [#2817](https://github.com/Urigo/accounter-fullstack/pull/2817)
  [`c0f92c5`](https://github.com/Urigo/accounter-fullstack/commit/c0f92c52dcf9a8533fd5fc82283d68d806563b69)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.33.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.33.0)
    (from `24.32.1`, in `dependencies`)

- [#2838](https://github.com/Urigo/accounter-fullstack/pull/2838)
  [`8714356`](https://github.com/Urigo/accounter-fullstack/commit/87143565511953c4ccf72200c0a5862d75f66243)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.33.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.33.1)
    (from `24.33.0`, in `dependencies`)

- [#2847](https://github.com/Urigo/accounter-fullstack/pull/2847)
  [`827634d`](https://github.com/Urigo/accounter-fullstack/commit/827634dfce2a661e8368990c60065c44e09a7502)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.34.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.34.0)
    (from `24.33.1`, in `dependencies`)

- [#2909](https://github.com/Urigo/accounter-fullstack/pull/2909)
  [`f95116f`](https://github.com/Urigo/accounter-fullstack/commit/f95116fabaa702e3cc0a8fe528dac97f26405ca8)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.35.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.35.0)
    (from `24.34.0`, in `dependencies`)

## 0.1.9

### Patch Changes

- [#2775](https://github.com/Urigo/accounter-fullstack/pull/2775)
  [`3ace155`](https://github.com/Urigo/accounter-fullstack/commit/3ace1558465d4246a815b238543beb68527c4be0)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.32.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.32.0)
    (from `24.31.0`, in `dependencies`)

- [#2778](https://github.com/Urigo/accounter-fullstack/pull/2778)
  [`eb4e853`](https://github.com/Urigo/accounter-fullstack/commit/eb4e853581ac5cded01c5c804ee4894f9fb7dff6)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.32.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.32.1)
    (from `24.32.0`, in `dependencies`)

## 0.1.8

### Patch Changes

- [#2537](https://github.com/Urigo/accounter-fullstack/pull/2537)
  [`da5c478`](https://github.com/Urigo/accounter-fullstack/commit/da5c478e05379bdc81217794bed436e8f8c65b42)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.23.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.23.0)
    (from `24.22.3`, in `dependencies`)

- [#2564](https://github.com/Urigo/accounter-fullstack/pull/2564)
  [`db6907d`](https://github.com/Urigo/accounter-fullstack/commit/db6907d59f233df4059ab3de1b4ece3735ae02f1)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.25.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.25.0)
    (from `24.23.0`, in `dependencies`)

- [#2595](https://github.com/Urigo/accounter-fullstack/pull/2595)
  [`738c3d7`](https://github.com/Urigo/accounter-fullstack/commit/738c3d75046cbd3b6a091b3ede84f292ebf7e12c)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.26.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.26.0)
    (from `24.25.0`, in `dependencies`)

- [#2605](https://github.com/Urigo/accounter-fullstack/pull/2605)
  [`863a592`](https://github.com/Urigo/accounter-fullstack/commit/863a592f83b480a82156c829914b7e7a270a3f96)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency [`puppeteer@24.26.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.26.0)
    (from `24.25.0`, in `dependencies`)

- [#2612](https://github.com/Urigo/accounter-fullstack/pull/2612)
  [`232f7c2`](https://github.com/Urigo/accounter-fullstack/commit/232f7c2276aad578000ff99f264ea0b978079906)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.26.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.26.1)
    (from `24.26.0`, in `dependencies`)

- [#2618](https://github.com/Urigo/accounter-fullstack/pull/2618)
  [`5d24324`](https://github.com/Urigo/accounter-fullstack/commit/5d24324d9f5ba6e5875a331afe55d999e510451f)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency [`puppeteer@24.26.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.26.0)
    (from `24.23.0`, in `dependencies`)

- [#2626](https://github.com/Urigo/accounter-fullstack/pull/2626)
  [`b2049c0`](https://github.com/Urigo/accounter-fullstack/commit/b2049c0a242afb4dc1f63366a6e4611050b3c7c0)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency [`puppeteer@24.26.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.26.1)
    (from `24.26.0`, in `dependencies`)

- [#2629](https://github.com/Urigo/accounter-fullstack/pull/2629)
  [`6244c1b`](https://github.com/Urigo/accounter-fullstack/commit/6244c1bbafa7029f426bdaf796d830ff62cee006)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency [`puppeteer@24.26.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.26.1)
    (from `24.26.0`, in `dependencies`)

- [#2634](https://github.com/Urigo/accounter-fullstack/pull/2634)
  [`b05ab20`](https://github.com/Urigo/accounter-fullstack/commit/b05ab20692349fbc7b74f36d9f0f19c02f5ba9a3)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency [`puppeteer@24.26.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.26.1)
    (from `24.26.0`, in `dependencies`)

- [#2639](https://github.com/Urigo/accounter-fullstack/pull/2639)
  [`0792f80`](https://github.com/Urigo/accounter-fullstack/commit/0792f80e6c83326e63066e3d51c65cf554cb0a6e)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.27.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.27.0)
    (from `24.26.1`, in `dependencies`)

- [#2655](https://github.com/Urigo/accounter-fullstack/pull/2655)
  [`e3dc806`](https://github.com/Urigo/accounter-fullstack/commit/e3dc80677201cdbdd038953b572486c25119989e)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency [`puppeteer@24.29.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.29.0)
    (from `24.28.0`, in `dependencies`)

- [#2662](https://github.com/Urigo/accounter-fullstack/pull/2662)
  [`fa15c75`](https://github.com/Urigo/accounter-fullstack/commit/fa15c754be3cf82893a3573b4ebe60776c96a296)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.28.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.28.0)
    (from `24.27.0`, in `dependencies`)

- [#2672](https://github.com/Urigo/accounter-fullstack/pull/2672)
  [`1161b70`](https://github.com/Urigo/accounter-fullstack/commit/1161b70fb160f4518a69ac50f9ff38323b1b73d7)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.29.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.29.0)
    (from `24.28.0`, in `dependencies`)

- [#2685](https://github.com/Urigo/accounter-fullstack/pull/2685)
  [`80402e0`](https://github.com/Urigo/accounter-fullstack/commit/80402e07198a7c6bb78aa9402df7ea4ead779411)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.29.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.29.1)
    (from `24.29.0`, in `dependencies`)

- [#2698](https://github.com/Urigo/accounter-fullstack/pull/2698)
  [`693ae31`](https://github.com/Urigo/accounter-fullstack/commit/693ae31a912394f807db35939b572cab294b6254)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.30.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.30.0)
    (from `24.29.1`, in `dependencies`)

- [#2731](https://github.com/Urigo/accounter-fullstack/pull/2731)
  [`1c5fbf5`](https://github.com/Urigo/accounter-fullstack/commit/1c5fbf58f10dab080c9a47897c15d320fda79560)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.31.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.31.0)
    (from `24.30.0`, in `dependencies`)

## 0.1.7

### Patch Changes

- [#2431](https://github.com/Urigo/accounter-fullstack/pull/2431)
  [`ba17ccf`](https://github.com/Urigo/accounter-fullstack/commit/ba17ccf0b15293482de55a1cc7a61ff96c1fc757)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.16.2` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.16.2)
    (from `24.16.1`, in `dependencies`)

- [#2447](https://github.com/Urigo/accounter-fullstack/pull/2447)
  [`bea6736`](https://github.com/Urigo/accounter-fullstack/commit/bea67367a767eed5cb9680953bf04a3f21f168eb)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.17.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.17.0)
    (from `24.16.2`, in `dependencies`)

- [#2477](https://github.com/Urigo/accounter-fullstack/pull/2477)
  [`b735a60`](https://github.com/Urigo/accounter-fullstack/commit/b735a605ecd10bf153a9015873e3a09a96696e49)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.18.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.18.0)
    (from `24.17.0`, in `dependencies`)

- [#2487](https://github.com/Urigo/accounter-fullstack/pull/2487)
  [`b271a72`](https://github.com/Urigo/accounter-fullstack/commit/b271a727016449234cb6f83f1cadf4696816b018)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.20.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.20.0)
    (from `24.18.0`, in `dependencies`)

- [#2489](https://github.com/Urigo/accounter-fullstack/pull/2489)
  [`05129a7`](https://github.com/Urigo/accounter-fullstack/commit/05129a7913520dcbc129fcac05787280834db8a5)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.20.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.20.0)
    (from `24.18.0`, in `dependencies`)

- [#2499](https://github.com/Urigo/accounter-fullstack/pull/2499)
  [`4e931f8`](https://github.com/Urigo/accounter-fullstack/commit/4e931f8767ae1a6a2ed10a120147ca42c2730273)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.20.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.20.0)
    (from `24.18.0`, in `dependencies`)

- [#2506](https://github.com/Urigo/accounter-fullstack/pull/2506)
  [`066c15b`](https://github.com/Urigo/accounter-fullstack/commit/066c15bb397680086f265754f83578d30efbc753)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.21.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.21.0)
    (from `24.20.0`, in `dependencies`)

- [#2515](https://github.com/Urigo/accounter-fullstack/pull/2515)
  [`ce8be3d`](https://github.com/Urigo/accounter-fullstack/commit/ce8be3d02d7add80e30bcac39facd4b775e1dc76)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.22.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.22.0)
    (from `24.21.0`, in `dependencies`)

- [#2522](https://github.com/Urigo/accounter-fullstack/pull/2522)
  [`df6b635`](https://github.com/Urigo/accounter-fullstack/commit/df6b63558a951ae7a318515d1d8b86b1b49a74a0)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.22.3` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.22.3)
    (from `24.22.0`, in `dependencies`)

## 0.1.6

### Patch Changes

- [#2262](https://github.com/Urigo/accounter-fullstack/pull/2262)
  [`85837b6`](https://github.com/Urigo/accounter-fullstack/commit/85837b61315e64bc46e23f0f1fafaa7ab5bd4225)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.11.2` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.11.2)
    (from `24.11.1`, in `dependencies`)

- [#2282](https://github.com/Urigo/accounter-fullstack/pull/2282)
  [`4cb0e51`](https://github.com/Urigo/accounter-fullstack/commit/4cb0e5157c86afa4f0463678497aac95a2d745e3)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.12.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.12.0)
    (from `24.11.2`, in `dependencies`)

- [#2289](https://github.com/Urigo/accounter-fullstack/pull/2289)
  [`bd7a74b`](https://github.com/Urigo/accounter-fullstack/commit/bd7a74b173994b6449d250e4868509a1243e5af6)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.12.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.12.1)
    (from `24.12.0`, in `dependencies`)

- [#2293](https://github.com/Urigo/accounter-fullstack/pull/2293)
  [`3a511ca`](https://github.com/Urigo/accounter-fullstack/commit/3a511ca20d9cf7f62f0d5f6c1f8283d103160de4)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.12.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.12.1)
    (from `24.12.0`, in `dependencies`)

- [#2316](https://github.com/Urigo/accounter-fullstack/pull/2316)
  [`d4a89ca`](https://github.com/Urigo/accounter-fullstack/commit/d4a89cab625acc4508c5c24406d854b81e0dca17)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.14.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.14.0)
    (from `24.12.1`, in `dependencies`)

- [#2340](https://github.com/Urigo/accounter-fullstack/pull/2340)
  [`c780752`](https://github.com/Urigo/accounter-fullstack/commit/c7807521d63627f4013fd76df546a038df484c05)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.15.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.15.0)
    (from `24.14.0`, in `dependencies`)

- [#2401](https://github.com/Urigo/accounter-fullstack/pull/2401)
  [`1e77823`](https://github.com/Urigo/accounter-fullstack/commit/1e7782360c45edcce414b9f0ed69e2edf7ef572c)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.16.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.16.1)
    (from `24.15.0`, in `dependencies`)

## 0.1.5

### Patch Changes

- [#1997](https://github.com/Urigo/accounter-fullstack/pull/1997)
  [`4c91e4e`](https://github.com/Urigo/accounter-fullstack/commit/4c91e4ee9d2bee269148a6ea2837382a37bed255)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.5.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.5.0)
    (from `24.4.0`, in `dependencies`)

- [#2012](https://github.com/Urigo/accounter-fullstack/pull/2012)
  [`24a9877`](https://github.com/Urigo/accounter-fullstack/commit/24a987795b86ee2347d6ceee747c9f4c3291db5b)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.6.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.6.0)
    (from `24.5.0`, in `dependencies`)

- [#2042](https://github.com/Urigo/accounter-fullstack/pull/2042)
  [`68f2f27`](https://github.com/Urigo/accounter-fullstack/commit/68f2f2712ad7342e03394b55118c5797fcc7d7e9)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.6.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.6.1)
    (from `24.6.0`, in `dependencies`)

- [#2075](https://github.com/Urigo/accounter-fullstack/pull/2075)
  [`1552b0e`](https://github.com/Urigo/accounter-fullstack/commit/1552b0e2e9527411beb6594c96476b154d7306e4)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.7.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.7.1)
    (from `24.6.1`, in `dependencies`)

- [#2086](https://github.com/Urigo/accounter-fullstack/pull/2086)
  [`5308911`](https://github.com/Urigo/accounter-fullstack/commit/530891185ab33f53299fa7fc8c623104e1b1dc94)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency [`puppeteer@24.8.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.8.0)
    (from `24.7.1`, in `dependencies`)

- [#2100](https://github.com/Urigo/accounter-fullstack/pull/2100)
  [`8af4bdb`](https://github.com/Urigo/accounter-fullstack/commit/8af4bdb8abc2ae36c8c3e2e3a75a201f9071c8d1)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.8.2` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.8.2)
    (from `24.8.0`, in `dependencies`)

- [#2160](https://github.com/Urigo/accounter-fullstack/pull/2160)
  [`433c1b8`](https://github.com/Urigo/accounter-fullstack/commit/433c1b8c272980f9ba3fa1f39ef731d642ae80c1)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency [`puppeteer@24.10.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.10.0)
    (from `24.9.0`, in `dependencies`)

- [#2182](https://github.com/Urigo/accounter-fullstack/pull/2182)
  [`a271789`](https://github.com/Urigo/accounter-fullstack/commit/a2717899d25c4b476ac1e12cd70a08a39ad2b924)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.10.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.10.0)
    (from `24.9.0`, in `dependencies`)

- [#2218](https://github.com/Urigo/accounter-fullstack/pull/2218)
  [`2325c46`](https://github.com/Urigo/accounter-fullstack/commit/2325c467ab09cd9414f4dcf82a0646847d2dc974)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.10.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.10.1)
    (from `24.10.0`, in `dependencies`)

- [#2222](https://github.com/Urigo/accounter-fullstack/pull/2222)
  [`0edd716`](https://github.com/Urigo/accounter-fullstack/commit/0edd71632c36a652b438fd8839b68491668ed365)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.10.2` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.10.2)
    (from `24.10.1`, in `dependencies`)

- [#2245](https://github.com/Urigo/accounter-fullstack/pull/2245)
  [`1cc91dc`](https://github.com/Urigo/accounter-fullstack/commit/1cc91dc08196ecf6b9bafbeece23ceee908f4cfb)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.11.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.11.0)
    (from `24.10.2`, in `dependencies`)

- [#2246](https://github.com/Urigo/accounter-fullstack/pull/2246)
  [`12a8f20`](https://github.com/Urigo/accounter-fullstack/commit/12a8f205c1081a4f540bf14072ded447fbf619b0)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.11.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.11.1)
    (from `24.11.0`, in `dependencies`)

## 0.1.4

### Patch Changes

- [#1519](https://github.com/Urigo/accounter-fullstack/pull/1519)
  [`a60016c`](https://github.com/Urigo/accounter-fullstack/commit/a60016ce4fdff20715dc0b00340e343dd5493c1b)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@23.11.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/23.11.0)
    (from `23.10.4`, in `dependencies`)

- [#1528](https://github.com/Urigo/accounter-fullstack/pull/1528)
  [`f592f83`](https://github.com/Urigo/accounter-fullstack/commit/f592f838216f794f911e53365fd740fb87e07ace)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@23.11.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/23.11.1)
    (from `23.11.0`, in `dependencies`)

- [#1583](https://github.com/Urigo/accounter-fullstack/pull/1583)
  [`9e07bd5`](https://github.com/Urigo/accounter-fullstack/commit/9e07bd5bbaa8dcf62ba820bbbab2348a1bd7e54c)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.0.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.0.0)
    (from `23.11.1`, in `dependencies`)

- [#1596](https://github.com/Urigo/accounter-fullstack/pull/1596)
  [`c845a24`](https://github.com/Urigo/accounter-fullstack/commit/c845a24450cecedf40b9e32568a5008cd0d63da9)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency [`puppeteer@24.1.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.1.0)
    (from `24.0.0`, in `dependencies`)

- [#1598](https://github.com/Urigo/accounter-fullstack/pull/1598)
  [`685ba5b`](https://github.com/Urigo/accounter-fullstack/commit/685ba5b01a3894547e91b1f7a71dc6e224a16568)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.1.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.1.0)
    (from `24.0.0`, in `dependencies`)

- [#1629](https://github.com/Urigo/accounter-fullstack/pull/1629)
  [`424065e`](https://github.com/Urigo/accounter-fullstack/commit/424065ea0311f8293b3b5f00d69b0fc561e47442)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.1.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.1.1)
    (from `24.1.0`, in `dependencies`)

- [#1677](https://github.com/Urigo/accounter-fullstack/pull/1677)
  [`8fac177`](https://github.com/Urigo/accounter-fullstack/commit/8fac1774d963db56ebfbbee0b7d1d1c02af3cced)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.2.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.2.0)
    (from `24.1.1`, in `dependencies`)

- [#1706](https://github.com/Urigo/accounter-fullstack/pull/1706)
  [`eaf31e9`](https://github.com/Urigo/accounter-fullstack/commit/eaf31e9cfe56ac1f2a954dc986148fcb38d1e63b)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.2.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.2.1)
    (from `24.2.0`, in `dependencies`)

- [#1790](https://github.com/Urigo/accounter-fullstack/pull/1790)
  [`56a0d24`](https://github.com/Urigo/accounter-fullstack/commit/56a0d243c46ec3bf22f31c5b2ef8276e4a79ced5)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency [`puppeteer@24.3.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.3.0)
    (from `24.2.1`, in `dependencies`)

- [#1796](https://github.com/Urigo/accounter-fullstack/pull/1796)
  [`591f4ba`](https://github.com/Urigo/accounter-fullstack/commit/591f4bab12eb88b045cf15f6f6644e8419baf122)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.3.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.3.0)
    (from `24.2.1`, in `dependencies`)

- [#1841](https://github.com/Urigo/accounter-fullstack/pull/1841)
  [`d460cd1`](https://github.com/Urigo/accounter-fullstack/commit/d460cd1cdd7d7af6beeffbbb29356273181eb143)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.3.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.3.1)
    (from `24.3.0`, in `dependencies`)

- [#1861](https://github.com/Urigo/accounter-fullstack/pull/1861)
  [`c636553`](https://github.com/Urigo/accounter-fullstack/commit/c636553dd611676a967a9f6abdd0ec57df3bb27a)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.4.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.4.0)
    (from `24.3.1`, in `dependencies`)

## 0.1.3

### Patch Changes

- [#1217](https://github.com/Urigo/accounter-fullstack/pull/1217)
  [`865f18c`](https://github.com/Urigo/accounter-fullstack/commit/865f18c99ebe1156e5173233ef8a374c4278a072)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@23.4.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/23.4.1)
    (from `23.4.0`, in `dependencies`)

- [#1242](https://github.com/Urigo/accounter-fullstack/pull/1242)
  [`c8d4af1`](https://github.com/Urigo/accounter-fullstack/commit/c8d4af1914704e67ed27dda2246aa197a8e6fa78)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@23.5.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/23.5.0)
    (from `23.4.1`, in `dependencies`)

- [#1249](https://github.com/Urigo/accounter-fullstack/pull/1249)
  [`997a9e7`](https://github.com/Urigo/accounter-fullstack/commit/997a9e741ee6ec740723a23bac8e3e4b2fe581b3)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@23.5.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/23.5.1)
    (from `23.5.0`, in `dependencies`)

- [#1257](https://github.com/Urigo/accounter-fullstack/pull/1257)
  [`5258eef`](https://github.com/Urigo/accounter-fullstack/commit/5258eefe1a946b53c519c8d115d1caf901e47d1f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@23.5.2` ↗︎](https://www.npmjs.com/package/puppeteer/v/23.5.2)
    (from `23.5.1`, in `dependencies`)

- [#1261](https://github.com/Urigo/accounter-fullstack/pull/1261)
  [`f5ae7a3`](https://github.com/Urigo/accounter-fullstack/commit/f5ae7a346d7309a7d24a04641c667de0a483aff4)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@23.5.3` ↗︎](https://www.npmjs.com/package/puppeteer/v/23.5.3)
    (from `23.5.2`, in `dependencies`)

- [#1277](https://github.com/Urigo/accounter-fullstack/pull/1277)
  [`0fd1c01`](https://github.com/Urigo/accounter-fullstack/commit/0fd1c0195c38c92b601c51120d82004b36875001)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@23.6.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/23.6.0)
    (from `23.5.3`, in `dependencies`)

- [#1304](https://github.com/Urigo/accounter-fullstack/pull/1304)
  [`c4e068b`](https://github.com/Urigo/accounter-fullstack/commit/c4e068b59ce59fd5ad94a6591f22c5680f0e8bd1)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@23.6.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/23.6.1)
    (from `23.6.0`, in `dependencies`)

- [#1320](https://github.com/Urigo/accounter-fullstack/pull/1320)
  [`d3286d1`](https://github.com/Urigo/accounter-fullstack/commit/d3286d125dc631e7156eaf9acf03bfe7e2e1a56a)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@23.7.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/23.7.0)
    (from `23.6.1`, in `dependencies`)

- [#1331](https://github.com/Urigo/accounter-fullstack/pull/1331)
  [`2840cd8`](https://github.com/Urigo/accounter-fullstack/commit/2840cd8f5287cd16fc3526d25975697c04dded84)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@23.7.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/23.7.1)
    (from `23.7.0`, in `dependencies`)

- [#1367](https://github.com/Urigo/accounter-fullstack/pull/1367)
  [`13ded2a`](https://github.com/Urigo/accounter-fullstack/commit/13ded2a8a4c8877a88aa9dd4eb0b1241de614bc8)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@23.8.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/23.8.0)
    (from `23.7.1`, in `dependencies`)

- [#1402](https://github.com/Urigo/accounter-fullstack/pull/1402)
  [`9d68596`](https://github.com/Urigo/accounter-fullstack/commit/9d68596ac33d436cb0f38d3e58187ddb540d97ab)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@23.9.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/23.9.0)
    (from `23.8.0`, in `dependencies`)

- [#1441](https://github.com/Urigo/accounter-fullstack/pull/1441)
  [`8de1073`](https://github.com/Urigo/accounter-fullstack/commit/8de1073ca3403af9be338429687ea792aa4cf714)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@23.10.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/23.10.0)
    (from `23.9.0`, in `dependencies`)

- [#1446](https://github.com/Urigo/accounter-fullstack/pull/1446)
  [`e63dd34`](https://github.com/Urigo/accounter-fullstack/commit/e63dd34f98dd61eda3d31b3e419124a05bc6f0a7)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@23.10.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/23.10.1)
    (from `23.10.0`, in `dependencies`)

- [#1465](https://github.com/Urigo/accounter-fullstack/pull/1465)
  [`80db5f9`](https://github.com/Urigo/accounter-fullstack/commit/80db5f942012c2ed5e57ac28e7e45f1eedd746b0)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@23.10.2` ↗︎](https://www.npmjs.com/package/puppeteer/v/23.10.2)
    (from `23.10.1`, in `dependencies`)

- [#1471](https://github.com/Urigo/accounter-fullstack/pull/1471)
  [`c156ef8`](https://github.com/Urigo/accounter-fullstack/commit/c156ef8c85f8540147db506aef4e11e2a9c0ea66)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@23.10.3` ↗︎](https://www.npmjs.com/package/puppeteer/v/23.10.3)
    (from `23.10.2`, in `dependencies`)

- [#1488](https://github.com/Urigo/accounter-fullstack/pull/1488)
  [`6581954`](https://github.com/Urigo/accounter-fullstack/commit/6581954f05f7d216c24d7fb13772d2941ca241a4)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@23.10.4` ↗︎](https://www.npmjs.com/package/puppeteer/v/23.10.4)
    (from `23.10.3`, in `dependencies`)

## 0.1.2

### Patch Changes

- [#1096](https://github.com/Urigo/accounter-fullstack/pull/1096)
  [`ea79af7`](https://github.com/Urigo/accounter-fullstack/commit/ea79af7090008572abdeaae7362dafa74453c298)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@23.1.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/23.1.1)
    (from `23.1.0`, in `dependencies`)

- [#1129](https://github.com/Urigo/accounter-fullstack/pull/1129)
  [`93d20ec`](https://github.com/Urigo/accounter-fullstack/commit/93d20ec62c74e3c78c23007e78150ad321b2dd97)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@23.2.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/23.2.0)
    (from `23.1.1`, in `dependencies`)

- [#1139](https://github.com/Urigo/accounter-fullstack/pull/1139)
  [`158ed9b`](https://github.com/Urigo/accounter-fullstack/commit/158ed9bebd6d4e2c1bca27fbebe539b7805e034d)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@23.2.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/23.2.1)
    (from `23.2.0`, in `dependencies`)

- [#1156](https://github.com/Urigo/accounter-fullstack/pull/1156)
  [`c2144ab`](https://github.com/Urigo/accounter-fullstack/commit/c2144abb23d5f45465ea5b1d3bad22c5595cd490)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@23.2.2` ↗︎](https://www.npmjs.com/package/puppeteer/v/23.2.2)
    (from `23.2.1`, in `dependencies`)

- [#1167](https://github.com/Urigo/accounter-fullstack/pull/1167)
  [`6ad14cb`](https://github.com/Urigo/accounter-fullstack/commit/6ad14cbc773cfab4218b8e85950571a42f6962c6)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@23.3.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/23.3.0)
    (from `23.2.2`, in `dependencies`)

- [#1178](https://github.com/Urigo/accounter-fullstack/pull/1178)
  [`d67572c`](https://github.com/Urigo/accounter-fullstack/commit/d67572cbc82d7da308e7f37430c0d05ef8573915)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@23.3.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/23.3.1)
    (from `23.3.0`, in `dependencies`)

- [#1200](https://github.com/Urigo/accounter-fullstack/pull/1200)
  [`91a52bf`](https://github.com/Urigo/accounter-fullstack/commit/91a52bfd20f0c66f115ba6c23419fa9ab6fd6806)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@23.4.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/23.4.0)
    (from `23.3.1`, in `dependencies`)

- [#1203](https://github.com/Urigo/accounter-fullstack/pull/1203)
  [`29a9c19`](https://github.com/Urigo/accounter-fullstack/commit/29a9c19e060284e9079851c178688d5d96ef3edf)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@23.4.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/23.4.0)
    (from `23.3.1`, in `dependencies`)

## 0.1.1

### Patch Changes

- [#1029](https://github.com/Urigo/accounter-fullstack/pull/1029)
  [`fd4e46f`](https://github.com/Urigo/accounter-fullstack/commit/fd4e46fa007790936fa71acd65a55f9d1e068940)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@23.0.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/23.0.1)
    (from `22.15.0`, in `dependencies`)

- [#1043](https://github.com/Urigo/accounter-fullstack/pull/1043)
  [`bfc6db0`](https://github.com/Urigo/accounter-fullstack/commit/bfc6db02175a59b5e23dcfe1053bb1626e682228)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@23.0.2` ↗︎](https://www.npmjs.com/package/puppeteer/v/23.0.2)
    (from `23.0.1`, in `dependencies`)

- [#1062](https://github.com/Urigo/accounter-fullstack/pull/1062)
  [`a6a1869`](https://github.com/Urigo/accounter-fullstack/commit/a6a1869f9e86ef1f714f2ff48fdb8915b0596982)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@23.1.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/23.1.0)
    (from `23.0.2`, in `dependencies`)

- [#493](https://github.com/Urigo/accounter-fullstack/pull/493)
  [`8f9129d`](https://github.com/Urigo/accounter-fullstack/commit/8f9129da17b6880770a701ba08c95bc9a6e505af)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@22.5.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/22.5.0)
    (from `22.4.1`, in `dependencies`)

- [#510](https://github.com/Urigo/accounter-fullstack/pull/510)
  [`45971d4`](https://github.com/Urigo/accounter-fullstack/commit/45971d447361a58dd6b9578710c7d1f0b2188499)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@22.6.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/22.6.0)
    (from `22.5.0`, in `dependencies`)

- [#525](https://github.com/Urigo/accounter-fullstack/pull/525)
  [`a82e289`](https://github.com/Urigo/accounter-fullstack/commit/a82e289b9f11ee91f17f04997c1168c24ffd50b7)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency [`puppeteer@22.6.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/22.6.1)
    (from `22.6.0`, in `dependencies`)

- [#548](https://github.com/Urigo/accounter-fullstack/pull/548)
  [`efac26d`](https://github.com/Urigo/accounter-fullstack/commit/efac26d2fc628c516d35c18f30080fb74477d3f2)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@22.6.2` ↗︎](https://www.npmjs.com/package/puppeteer/v/22.6.2)
    (from `22.6.1`, in `dependencies`)

- [#568](https://github.com/Urigo/accounter-fullstack/pull/568)
  [`25997c6`](https://github.com/Urigo/accounter-fullstack/commit/25997c6096bc7b8b2aa751ab3f3f7d707651f055)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@22.6.3` ↗︎](https://www.npmjs.com/package/puppeteer/v/22.6.3)
    (from `22.6.2`, in `dependencies`)

- [#604](https://github.com/Urigo/accounter-fullstack/pull/604)
  [`3d84bf4`](https://github.com/Urigo/accounter-fullstack/commit/3d84bf4fadf8a7d92b16f3117db5064857a9ce29)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@22.6.5` ↗︎](https://www.npmjs.com/package/puppeteer/v/22.6.5)
    (from `22.6.3`, in `dependencies`)

- [#620](https://github.com/Urigo/accounter-fullstack/pull/620)
  [`52100a9`](https://github.com/Urigo/accounter-fullstack/commit/52100a91229bf9606c787f70d2caf930851d3466)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@22.7.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/22.7.0)
    (from `22.6.5`, in `dependencies`)

- [#624](https://github.com/Urigo/accounter-fullstack/pull/624)
  [`0857f2e`](https://github.com/Urigo/accounter-fullstack/commit/0857f2e9eb2d0530735506202a45d9f999477298)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@22.7.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/22.7.1)
    (from `22.7.0`, in `dependencies`)

- [#630](https://github.com/Urigo/accounter-fullstack/pull/630)
  [`c14a717`](https://github.com/Urigo/accounter-fullstack/commit/c14a7177450ed1356c1207def795b91322306593)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`ajv@8.13.0` ↗︎](https://www.npmjs.com/package/ajv/v/8.13.0) (from `8.12.0`,
    in `dependencies`)

- [#638](https://github.com/Urigo/accounter-fullstack/pull/638)
  [`d4c95ce`](https://github.com/Urigo/accounter-fullstack/commit/d4c95ce52f0558ae0a8721291a9c42165d1ea81d)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@22.8.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/22.8.0)
    (from `22.7.1`, in `dependencies`)

- [#663](https://github.com/Urigo/accounter-fullstack/pull/663)
  [`da3a8bc`](https://github.com/Urigo/accounter-fullstack/commit/da3a8bc33b7bca0ccde2fba8e2b67e4e961dbabf)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@22.8.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/22.8.1)
    (from `22.8.0`, in `dependencies`)

- [#670](https://github.com/Urigo/accounter-fullstack/pull/670)
  [`76bae0d`](https://github.com/Urigo/accounter-fullstack/commit/76bae0d19642fa9837ad44287809798f37dbfc25)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@22.9.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/22.9.0)
    (from `22.8.1`, in `dependencies`)

- [#699](https://github.com/Urigo/accounter-fullstack/pull/699)
  [`8d09ef1`](https://github.com/Urigo/accounter-fullstack/commit/8d09ef1946fb078429504fd519366ddd32869bf8)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@22.10.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/22.10.0)
    (from `22.9.0`, in `dependencies`)

- [#703](https://github.com/Urigo/accounter-fullstack/pull/703)
  [`a7c92f9`](https://github.com/Urigo/accounter-fullstack/commit/a7c92f994d22b4d6b058523576efc207ef7327c1)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`ajv@8.14.0` ↗︎](https://www.npmjs.com/package/ajv/v/8.14.0) (from `8.13.0`,
    in `dependencies`)

- [#743](https://github.com/Urigo/accounter-fullstack/pull/743)
  [`061976d`](https://github.com/Urigo/accounter-fullstack/commit/061976d60098b21b8a5a5aef7c7746f27fb58a66)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`ajv@8.16.0` ↗︎](https://www.npmjs.com/package/ajv/v/8.16.0) (from `8.14.0`,
    in `dependencies`)

- [#768](https://github.com/Urigo/accounter-fullstack/pull/768)
  [`29fb7ae`](https://github.com/Urigo/accounter-fullstack/commit/29fb7aec6783d3c022ab172d0d62fe8bca9273df)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@22.11.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/22.11.0)
    (from `22.10.0`, in `dependencies`)

- [#775](https://github.com/Urigo/accounter-fullstack/pull/775)
  [`2d6e286`](https://github.com/Urigo/accounter-fullstack/commit/2d6e2867deba31a6b493241f175b88bc11408c3e)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@22.11.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/22.11.1)
    (from `22.11.0`, in `dependencies`)

- [#779](https://github.com/Urigo/accounter-fullstack/pull/779)
  [`7bbafe2`](https://github.com/Urigo/accounter-fullstack/commit/7bbafe2e1926677d67676292443d81eba32912a0)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@22.11.2` ↗︎](https://www.npmjs.com/package/puppeteer/v/22.11.2)
    (from `22.11.1`, in `dependencies`)

- [#793](https://github.com/Urigo/accounter-fullstack/pull/793)
  [`6408af9`](https://github.com/Urigo/accounter-fullstack/commit/6408af98843ce8e54205e14e29237d7a665dc824)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@22.12.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/22.12.0)
    (from `22.11.2`, in `dependencies`)

- [#811](https://github.com/Urigo/accounter-fullstack/pull/811)
  [`10b4fa0`](https://github.com/Urigo/accounter-fullstack/commit/10b4fa03cd4a38fcdb4069a1c2ea42d1713c040c)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@22.12.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/22.12.1)
    (from `22.12.0`, in `dependencies`)

- [#897](https://github.com/Urigo/accounter-fullstack/pull/897)
  [`5a4d273`](https://github.com/Urigo/accounter-fullstack/commit/5a4d27306a45298c8d2d9518a84ea31fc9f3e70a)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@22.13.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/22.13.0)
    (from `22.12.1`, in `dependencies`)

- [#901](https://github.com/Urigo/accounter-fullstack/pull/901)
  [`52a41f4`](https://github.com/Urigo/accounter-fullstack/commit/52a41f4f81c53ebde729bc15ff209a1d6eb8a7fe)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`ajv@8.17.1` ↗︎](https://www.npmjs.com/package/ajv/v/8.17.1) (from `8.16.0`,
    in `dependencies`)

- [#931](https://github.com/Urigo/accounter-fullstack/pull/931)
  [`666bb07`](https://github.com/Urigo/accounter-fullstack/commit/666bb0718426deb854d52603585f16b4c69feae6)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@22.13.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/22.13.1)
    (from `22.13.0`, in `dependencies`)

- [#969](https://github.com/Urigo/accounter-fullstack/pull/969)
  [`7694d53`](https://github.com/Urigo/accounter-fullstack/commit/7694d53f200b349096afd06f2a17ef5cbef0e94c)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@22.14.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/22.14.0)
    (from `22.13.1`, in `dependencies`)

- [#996](https://github.com/Urigo/accounter-fullstack/pull/996)
  [`c4fc0ff`](https://github.com/Urigo/accounter-fullstack/commit/c4fc0ffc061c54b31b2ea94e14aa2c59e6dc8a3c)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@22.15.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/22.15.0)
    (from `22.14.0`, in `dependencies`)

- [#470](https://github.com/Urigo/accounter-fullstack/pull/470)
  [`4c86678`](https://github.com/Urigo/accounter-fullstack/commit/4c866780ef1c78880f9b62854d5ab9a5eb74db95)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - Migrate accounter-toolkit into the monorepo

## 0.1.0

### Minor Changes

- [#210](https://github.com/gilgardosh/accounter-toolkit/pull/210)
  [`c84416c`](https://github.com/gilgardosh/accounter-toolkit/commit/c84416cb9c9f501b5f53b039985f5d2b24ea93c2)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - Drop support for NPM <18

### Patch Changes

- [#195](https://github.com/gilgardosh/accounter-toolkit/pull/195)
  [`f15970c`](https://github.com/gilgardosh/accounter-toolkit/commit/f15970cad8873e5965eb1fb9edea3e9998f14fc8)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@21.4.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/21.4.1)
    (from `21.4.0`, in `dependencies`)

- [#209](https://github.com/gilgardosh/accounter-toolkit/pull/209)
  [`412f860`](https://github.com/gilgardosh/accounter-toolkit/commit/412f86056a3c9b09a22fbaf71d99484d65589a60)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@21.6.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/21.6.1)
    (from `21.4.1`, in `dependencies`)

## 0.0.8

### Patch Changes

- [#181](https://github.com/gilgardosh/accounter-toolkit/pull/181)
  [`1df0d03`](https://github.com/gilgardosh/accounter-toolkit/commit/1df0d03d3efaa302759416c9ca7f98b40306cce8)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@21.1.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/21.1.1)
    (from `21.1.0`, in `dependencies`)

- [#192](https://github.com/gilgardosh/accounter-toolkit/pull/192)
  [`5f16cc4`](https://github.com/gilgardosh/accounter-toolkit/commit/5f16cc4a14a3f592023a80fca10f05e0fdc80c80)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@21.4.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/21.4.0)
    (from `21.1.1`, in `dependencies`)

- [#177](https://github.com/gilgardosh/accounter-toolkit/pull/177)
  [`eb0746b`](https://github.com/gilgardosh/accounter-toolkit/commit/eb0746b23cf82668dfd3a7443a09de5a9d0be37b)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - Root dependencies reorder and cleanup

## 0.0.7

### Patch Changes

- [#175](https://github.com/gilgardosh/accounter-toolkit/pull/175)
  [`44b7d77`](https://github.com/gilgardosh/accounter-toolkit/commit/44b7d77049640e6eb11497914b459ec3cf319d9e)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency [`puppeteer@21.1.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/21.1.0)
    (from `18.2.1`, in `dependencies`)

## 0.0.6

### Patch Changes

- [#151](https://github.com/gilgardosh/accounter-toolkit/pull/151)
  [`5d90460`](https://github.com/gilgardosh/accounter-toolkit/commit/5d90460d610113c48d7461eea73a8e5e23e02edc)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency [`dotenv@16.3.1` ↗︎](https://www.npmjs.com/package/dotenv/v/16.3.1) (from
    `16.0.3`, in `dependencies`)

- [#151](https://github.com/gilgardosh/accounter-toolkit/pull/151)
  [`5d90460`](https://github.com/gilgardosh/accounter-toolkit/commit/5d90460d610113c48d7461eea73a8e5e23e02edc)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - Dependency upgrades

## 0.0.5

### Patch Changes

- [#113](https://github.com/gilgardosh/accounter-toolkit/pull/113)
  [`88871c9`](https://github.com/gilgardosh/accounter-toolkit/commit/88871c928457a136c3fcf255c78f216cc4f7d08d)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - minor build enhancements

## 0.0.4

### Patch Changes

- [#102](https://github.com/gilgardosh/accounter-toolkit/pull/102)
  [`ae5b4f8`](https://github.com/gilgardosh/accounter-toolkit/commit/ae5b4f81e1d78caa4b18d226f835130e753f80f0)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - ESLint fixes

## 0.0.3

### Patch Changes

- [#97](https://github.com/gilgardosh/accounter-toolkit/pull/97)
  [`685e751`](https://github.com/gilgardosh/accounter-toolkit/commit/685e751eabfc584ddf0d96c96ee1203a3a5f84b5)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency [`ajv@8.11.2` ↗︎](https://www.npmjs.com/package/ajv/v/8.11.2) (from `8.11.0`,
    in `dependencies`)

## 0.0.2

### Patch Changes

- [#80](https://github.com/gilgardosh/accounter-toolkit/pull/80)
  [`d8590e4`](https://github.com/gilgardosh/accounter-toolkit/commit/d8590e473881e7bd33817d2ee2fdb67141599373)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency [`dotenv@16.0.3` ↗︎](https://www.npmjs.com/package/dotenv/v/16.0.3) (from
    `16.0.2`, in `dependencies`)
  - Updated dependency [`puppeteer@18.2.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/18.2.1)
    (from `16.2.0`, in `dependencies`)

- [#64](https://github.com/gilgardosh/accounter-toolkit/pull/64)
  [`aa8acb3`](https://github.com/gilgardosh/accounter-toolkit/commit/aa8acb39ed2d21336fcfe45b1b229975ee9d722b)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - Internal structure minor enhancement

## 0.0.1

### Patch Changes

- [`f2916bc`](https://github.com/gilgardosh/accounter-toolkit/commit/f2916bc3a20aa6028845dd068506b62e319d9546)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - First publish
