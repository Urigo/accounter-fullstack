---
paths:
  - 'packages/client/src/components/**/*.tsx'
  - 'packages/client/src/components/**/*.ts'
---

# React Component Conventions

- Functional components with named exports and `ReactElement` return type.
- Import shadcn/ui components from relative `./ui/<component>.js` paths.
- The scraper app compiles some of `components/ui` from this source
  (`packages/scraper-app/src/ui/components/accounter.ts` names them), so a change to one reaches it
  too. After such a change, also run `yarn workspace @accounter/scraper-app typecheck`.
- Prefer core Tailwind utility classes (`h-64`, `p-4`) over arbitrary values (`h-[500px]`,
  `p-[15px]`).

## Forms

Use `react-hook-form` + `zod` + shadcn `Form`:

```tsx
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { zodResolver } from '@hookform/resolvers/zod'
import { Form, FormField, FormItem, FormLabel, FormMessage } from '../../components/ui/form.js'
import { Input } from '../../components/ui/input.js'

const formSchema = z.object({ fieldName: z.string() })

export function FormComponent(): ReactElement {
  const form = useForm({ resolver: zodResolver(formSchema) })
  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)}>
        <FormField
          control={form.control}
          name="fieldName"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Label</FormLabel>
              <Input {...field} />
              <FormMessage />
            </FormItem>
          )}
        />
      </form>
    </Form>
  )
}
```

## Error & Loading States

Loading states use the animated Accounter abacus, from `src/components/ui/accounter-spinner.tsx`.
Both variants take the surrounding text colour and stand still under `prefers-reduced-motion`. Pick
by the shape of the slot:

- Wide and short — an overlay over a table, a full-width panel, a placeholder where a row of data is
  about to appear: `<AccounterBarSpinner />` (one rod, three beads, 10:3; keep any size override on
  that ratio).
- Roughly square — a whole route, a dialog, a card: `<AccounterSpinner />` (the full abacus, resized
  with `size-*`).
- Inline, inside a button or a table cell: `<Spinner />` from `src/components/ui/spinner.tsx` — the
  abacus is unreadable below ~40px.

Errors: `<Alert variant="destructive">` with `AlertTitle` and `AlertDescription` from
`src/components/ui/alert.tsx`.

## GraphQL Integration

- New queries go through Relay: a `graphql` tag in the component's file, read with `useFragment` or
  `useSectionQuery` (`packages/client/src/relay/README.md`). Screens still on urql read with
  `const [{ data, fetching, error }] = useQuery({ query: YourQueryDocument })`.
- Mutations: wrap in a custom hook under `src/hooks/` (e.g. `useAcceptInvitation`), a Relay
  `graphql` document over `useApiMutation`. It handles the errors, the server's refusals and the
  toasts (loading → success/error). Components consume the simplified `{ fetching, doAction }`
  return value — never call `useMutation` directly in a component.
- Mutations that create records, reach an external service or cost money opt in to
  `dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS }` (from `src/helpers/mutation-dedupe.ts`);
  updates, toggles and deletes don't. See `packages/client/CLAUDE.md`.

## Dialogs

Use shadcn `Dialog`, `DialogContent`, `DialogHeader`, `DialogTitle`, `DialogDescription`,
`DialogTrigger` — all from `../components/ui/dialog.js`.

## Performance

- `useMemo` for expensive computations.
- `useCallback` for stable handler references passed as props.
