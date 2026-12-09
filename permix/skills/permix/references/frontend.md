# Permix — frontend (React / Vue / Nuxt / Solid / Svelte)

Same pattern per framework subpath: one shared `permix` instance, `setup` once user known, wrap tree in provider, check in components.

Docs: https://permix.letstri.dev/docs/integrations/react

## React

### Provider

```tsx
import { PermixProvider } from 'permix/react'

import { permix } from './lib/permix'

export function App() {
  return (
    <PermixProvider permix={permix}>
      <AppRoutes /> {/* gated on isReady, see Hook */}
    </PermixProvider>
  )
}
```

### Setup after auth

`setup()` in auth effect once session loaded (guests too: all-false rules). Until `setup()` (or `PermixHydrate`) runs, every `check` — incl. `<Check>` — throws `PermixNotReadyError`; `<Routes />` rendered before session loads crashes → gate on `isReady`.

### Hook (wrap once)

```tsx
// hooks/use-permissions.ts
import { usePermix } from 'permix/react'

import { permix } from '../lib/permix'

export function usePermissions() {
  return usePermix(permix)
}

// auth effect
permix.setup(rulesFor(session))

function AppRoutes() {
  const { isReady } = usePermissions()
  return isReady ? <Routes /> : <Spinner />
}

function EditButton({ post }) {
  const { check, isReady } = usePermissions()
  if (!isReady) return null
  if (!check('post.update', post)) return null
  return <button>Edit</button>
}
```

Pass the **same** instance to `PermixProvider` and `usePermix`. Checks always use the provider's instance; `usePermix` argument only supplies types.

### Declarative `Check` component

```tsx
import { createComponents } from 'permix/react'

export const { Check } = createComponents(permix)

<Check path="post.create" otherwise={<span>Denied</span>}>
  <CreateForm />
</Check>

<Check path="post.update" data={post} reverse>
  Hidden when allowed; shown when denied
</Check>
```

`data` typed from the action at `path` (all frameworks' `Check`): required with `required: true`, optional with only `type`, type error without `type`. `<Check>` throws `PermixNotReadyError` before `setup()`/`hydrate()` like `check` — doesn't render `otherwise` while loading → gate on `isReady`.

### SSR

`PermixHydrate` + client `setup` again for function rules — see **SSR and hydration**.

## Vue

Docs: https://permix.letstri.dev/docs/integrations/vue

```vue
<script setup lang="ts">
import { PermixProvider } from 'permix/vue'

import { permix } from './lib/permix'
</script>

<template>
  <PermixProvider :permix="permix">
    <YourApp />
  </PermixProvider>
</template>
```

`usePermix(permix)` (`permix/vue`) → `{ check, isReady }`; `setup`/`check` flow as React. `isReady` = `ComputedRef`: `isReady.value` in `<script>`, auto-unwrapped in template. `createComponents(permix)` → typed `Check` (`path`, `data`, `reverse`, default + `otherwise` slots).

```vue
<script setup lang="ts">
import { usePermix } from 'permix/vue'

import { permix, Check } from './lib/permix' // export const { Check } = createComponents(permix)

const { check, isReady } = usePermix(permix)
</script>

<template>
  <div v-if="!isReady">Loading…</div>
  <Check v-else path="post.update" :data="post">
    <button>Edit</button>
    <template #otherwise>Denied</template>
  </Check>
</template>
```

SSR: `<PermixHydrate :state="state">` inside `PermixProvider`, then client `setup()` (see **SSR and hydration**).

## Nuxt

Docs: https://permix.letstri.dev/docs/integrations/nuxt

`permix/nuxt` = Nuxt module; don't hand-wire `permix/vue` in Nuxt. Rules in `shared/permix.ts` = function of JSON-serializable **context**; `server/permix.ts` returns context per request. Browser re-runs same rules with context → function rules work client-side, no separate client `setup`.

```ts
// nuxt.config.ts
export default defineNuxtConfig({ modules: ['permix/nuxt'] })

// shared/permix.ts — import from `permix/nuxt/define`, not `permix/nuxt`
import { definePermix } from 'permix/nuxt/define'

export default definePermix<
  { post: ['create', { name: 'update'; type: Post }] },
  { userId: string | null; role: 'admin' | 'user' | 'guest' }
>(({ userId, role }) => ({
  post: {
    create: role !== 'guest',
    update: (post) => post?.authorId === userId,
  },
}))

// server/permix.ts — auto-imported, runs at most once per request
export default definePermixContext(async (event) => {
  const session = await getUserSession(event)
  return {
    userId: session.user?.id ?? null,
    role: session.user?.role ?? 'guest',
  }
})
```

Auto-imports:

- `usePermix(name?)` → `{ check, isReady, error, permix }`. `check`: `false` until ready, never throws. `isReady`: loading finished, even if failed. `error`: load `Error` or `null` — set when `server/permix.ts` threw, `/_permix` failed or rules threw; cleared by successful refresh.
- `refreshPermix()`: call after login/logout; re-checks current page rule; on load error denies every check, sets `error`, rethrows.
- `<PermixCheck path :data reverse instance>` (`path`/`instance` typed from `shared/permix`).
- `definePageMeta({ permix: 'post.create' | { path, instance?, redirect? } })`: denied → 403 error page, also on client navigation.
- Server: `requirePermission(event, path, data?)` (403), `getPermix(event, name?)`, `getPermixContext(event)`.

Extra instances: one file each in `shared/permix/<name>.ts` (`index.ts` = default), all get same context. Skipped: `_`-prefixed, `*.test.*`, `*.spec.*`, `*.d.ts`.

Pitfalls:

- `import { definePermix } from 'permix/nuxt'` fails build — Nuxt forbids importing module entry from runtime code; use `permix/nuxt/define`.
- No secrets in context: sent to browser.
- `prerender` / `swr` / `isr` / `cache` / `ssr: false` pages render without permissions, load from `/_permix` after hydration → gate UI on `isReady`.
- Don't protect pages behind `prerender` / `swr` / `isr` / `cache` rules: HTML is shared, server can't enforce `definePageMeta({ permix })`. Guard data with `requirePermission` in server routes.
- Needs a server: `nuxt generate` / static hosting → every check denies.
- `permix.endpoint` is build-time (Nitro route fixed at build); no runtime config override.
- Auto-imports off → import server helpers from `permix/nuxt/server`.

## Solid

Docs: https://permix.letstri.dev/docs/integrations/solid

Provider, `usePermix`, `createComponents`, `PermixHydrate` from `permix/solid` (Solid 2, needs `@solidjs/web`; `permix/solid/v1` for Solid 1, same API). `isReady` = accessor: `isReady()`. Like React, `usePermix` / `createComponents` take the instance (or anything with `$inferDefinition`) for types, or definition as type arg: `usePermix<Definition>()`.

No React-style early returns (`if (!isReady) return null`): Solid component body runs once, check never re-runs. Keep conditions in JSX:

```tsx
import { Show } from 'solid-js'

const { check, isReady } = usePermix(permix)

return (
  <Show when={isReady()} fallback={<Spinner />}>
    <Show when={check('post.update', post)}>
      <button>Edit</button>
    </Show>
    {/* or: <Check path="post.update" data={post} otherwise={<p>Denied</p>}>…</Check> */}
  </Show>
)
```

## Svelte

Docs: https://permix.letstri.dev/docs/integrations/svelte

Svelte 5 required. Provider + hooks from `permix/svelte`; same steps as React.

```svelte
<script lang="ts">
  import { PermixProvider } from 'permix/svelte'
  import { permix } from './lib/permix'

  let { children } = $props()
</script>

<PermixProvider {permix}>
  {@render children()}
</PermixProvider>
```

`usePermix(permix)` → `{ check, isReady }`, `isReady` = reactive getter: read `permissions.isReady` (don't destructure). No standalone `Check` export — `createComponents(permix)` → typed `Check` with `children` / `otherwise` snippets.

## UX guidelines

- Loading/skeleton while `!isReady` — `check`/`<Check>` **throw** `PermixNotReadyError` before `setup()`/`hydrate()` in React, Vue, Solid, Svelte. Gate on `isReady` or hydrate first. (Only Nuxt `check`/`<PermixCheck>` return `false`.)
- Hide destructive actions when denied; disable-with-tooltip only if it explains why.
- Keep permission strings in sync with server middleware paths.

## SSR and hydration

Docs: https://permix.letstri.dev/docs/guide/hydration

Send JSON snapshot of booleans so first paint respects permissions without re-fetching policy on client.

```text
Server: setup(rules) → dehydrate() → send state
Client: hydrate(state) → setup(fullRules) → isReady() → check() / usePermix
```

### Server

```ts
permix.setup(serverRules)
const state = permix.dehydrate()
// { post: { create: true, read: false } } — functions evaluated once without data
```

Pass `state` to client (HTML, RSC payload, loader data, …).

### Client

```ts
permix.hydrate(state) // isReady() still FALSE — restores booleans only
permix.setup(clientRulesForUser) // restores functions + sets ready
```

Function rules **lost** in JSON (dehydrate calls them without data; missing required data → `false`). **Always `setup` again on client** with full rules (incl. closures), else dynamic/ReBAC checks wrong. Static-only (all booleans): still `setup` (same booleans) to mark ready.

### React

```tsx
import type { DehydratedState } from 'permix'
import { PermixHydrate, PermixProvider } from 'permix/react'

function App({
  dehydratedState,
}: {
  dehydratedState: DehydratedState<PermissionsDefinition>
}) {
  return (
    <PermixProvider permix={permix}>
      <PermixHydrate<PermissionsDefinition> state={dehydratedState}>
        <YourApp />
      </PermixHydrate>
    </PermixProvider>
  )
}
```

`PermixHydrate` type arg optional (React, Solid); checks `state` against definition. Run client `permix.setup(...)` where session is restored (after `PermixHydrate` mounts or in same auth effect).

**`setup()` wins over re-hydration.** `PermixHydrate` (React, Vue, Svelte, Solid) hydrates only while instance not ready: new `state` before `setup()` re-hydrates; after `setup()`, `state` changes (loader data, router context, refetch) ignored → function rules never replaced by booleans. To change permissions later, call `setup()` again — key on session, not state. Run it once session loaded, **incl. guests** (`rulesFor(null)`): skipping on logout keeps previous user's rules, since `PermixHydrate` no longer applies new `state`:

```tsx
useEffect(() => {
  if (!isSessionLoading) permix.setup(rulesFor(session)) // `session` may be `null`
}, [session, isSessionLoading])
```

- Instance already set up at page hydration → `PermixHydrate` still renders hydration pass from `state` (matches server markup), then switches to `setup()` rules.
- Direct `permix.hydrate()` (e.g. TanStack Start root `beforeLoad`) always replaces rules → follow with `setup()`.
- During SSR `PermixHydrate` hydrates a render-local instance (concurrent requests never share state). On server read via `usePermix` / `Check`, not `permix.check()` on module-level instance.
- Same tree rendered on server → per-request instance there; module-level instance is shared across concurrent requests.

### Next.js / TanStack Start / React Router

Use helpers from `permix/next`, `permix/tanstack-start`, `permix/react-router` — they wire dehydrate/hydrate into framework data flow. Docs: https://permix.letstri.dev/docs/integrations/next, https://permix.letstri.dev/docs/integrations/tanstack-start, https://permix.letstri.dev/docs/integrations/react-router

**Next.js**: `'use client'` providers still render on server → no module-level client instance. Create via `useState(() => createPermix<D>())` in provider (one per request in SSR, one per tab in browser), pass to `PermixProvider`. Client components: `usePermix<PermissionsDefinition>()` / `createComponents<PermissionsDefinition>()` with definition type from shared `lib/permix.ts` (types only, no server imports); checks read instance from nearest `PermixProvider`, so client never imports server helper. Never `setup()` a module-level core instance in client components.

**TanStack Start**: `permix.get(context)` only in server functions/routes. To check in `beforeLoad`/`loader`: core instance on **router context** in `getRouter()` (`context: { permix }`), typed via `createRootRouteWithContext`, hydrated in root `beforeLoad`, then `context.permix.check(...)` in child routes. Context type without runtime value → `context.permix` undefined. `beforeLoad` also runs on hover/intent **preloads**: skip hydrate when `preload` true (`beforeLoad: async ({ context, preload }) => { if (preload) return … }`); on client re-`setup()` full rules after each hydrate (hydrate replaces function rules with booleans). Server functions: `checkMiddleware` ([server.md](server.md)).

TanStack Start bundle caveat: `setupMiddleware()` callback importing server-only code (auth lib, DB client, `node:` builtins) leaks into client bundle — Start strips only `.server()` bodies visible in app source, not the one inside the library. Use `createMiddleware().server(permix.createSetupHandler(callback))` in `src/start.ts`: same behavior, boundary visible to compiler, callback pruned.

**React Router (v8)**:

- Root route `middleware` export: `permix.setupMiddleware(...)` (callback gets `{ request, context, params, url, pattern }`). Guard routes: `permix.checkMiddleware('post.create')` in their `middleware`. Loaders/actions data checks: `permix.checkOrThrow({ request, context }, 'post.update', post)`.
- Denials throw `data('Forbidden', { status: 403 })` → route `ErrorBoundary`. `onForbidden` must throw synchronously (e.g. `throw redirect()`); named function declaration conditionally throwing OK; `async` callback = type error; returned promise throws `PermixError`.
- Root loader returns `permix.dehydrate(context)`; root component creates client instance in `useState`, wraps `<Outlet />` in `PermixProvider` + `PermixHydrate`, calls `setup()` with full rules.
- Server middleware runs on client navigations only when a route on the page has a `loader` → give guarded routes one (`return null`, not `undefined`).
- Actions: guard missing records with `404` before `checkOrThrow`. Root loader returns only session fields rules need. Keep `usePermix`/`Check` out of root `ErrorBoundary` (no `PermixProvider` there).
- Data/SPA mode: client instance on `permix.context` in `createBrowserRouter({ getContext })`, same instance in `PermixProvider`.
- Framework mode with `clientMiddleware`/`clientLoader`: pass `getContext` to `<HydratedRouter>` in `entry.client.tsx`, set `permix.context` to the **same browser instance** `App` hydrates and `setup()`s, else client middleware checks a different never-ready instance. One browser singleton (e.g. `lib/permix.client.ts`) picked in root: `useState(() => typeof window === 'undefined' ? createPermix<D>() : browserPermix)` — still one per request on server.
- Don't store instance on `request`; use `context`.

### Pitfalls

| Issue | Cause |
| --- | --- |
| UI stuck not ready | `hydrate` without follow-up `setup` |
| Wrong dynamic checks | Relying on dehydrated booleans only |
| Mismatch server/client | Different schemas or missing actions in client `setup` |
| Function rules stop working after navigation/refetch | Direct `permix.hydrate()` (e.g. root `beforeLoad`) replaced them; `setup()` right after. (`PermixHydrate` ignores new `state` once `setup()` ran.) |
| Permissions stale after sign-in/out | `PermixHydrate` ignores new `state` after `setup()`; `setup()` again with new session's rules |
| `PermixNotReadyError` on first render | `<Check>`/`check` rendered before `setup()`/`hydrate()`; gate on `isReady` |

## Examples in the Permix repo

- React: https://github.com/letstri/permix/tree/main/examples/react
- Vue: https://github.com/letstri/permix/tree/main/examples/vue
- Solid: https://github.com/letstri/permix/tree/main/examples/solid
- Svelte: https://github.com/letstri/permix/tree/main/examples/svelte
- Next.js (SSR): https://github.com/letstri/permix/tree/main/examples/next
- Nuxt: https://github.com/letstri/permix/tree/main/examples/nuxt
- Role templates: https://github.com/letstri/permix/tree/main/examples/role-based
- ReBAC: https://github.com/letstri/permix/tree/main/examples/rebac
