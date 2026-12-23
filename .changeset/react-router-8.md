---
'@accounter/client': patch
---

Move to React Router 8. Everything is imported from `react-router` (and `RouterProvider` from
`react-router/dom`), since v8 drops the `react-router-dom` package. Breadcrumbs and page titles read
a route's data from `loaderData`, which replaces `data` on a route match.
