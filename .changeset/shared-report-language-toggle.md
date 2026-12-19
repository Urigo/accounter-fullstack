---
'@accounter/client': patch
---

Generalize the report language toggle and URL query-param hook that were private to the
depreciation report: `components/ui/report-lang-toggle.tsx` is now generic over the language type
with caller-supplied options, and `hooks/use-language-query-param.ts` takes the query param name,
default value, parser and omitted values. The depreciation report's `ReportLangToggle` and
`useReportLang` are thin wrappers around them, so its URL behavior (`?lang=he`, default omitted,
`replace` navigation, coexistence with the filters param) is unchanged and its tests pass as-is.
