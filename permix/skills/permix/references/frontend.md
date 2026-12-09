# Permix — frontend (React / Vue / Nuxt / Solid / Svelte)

Pick the package subpath for your framework. Pattern is the same: one shared `permix` instance, call `setup` when the user is known, wrap the tree, check in components.

Docs: https://permix.letstri.dev/docs/integrations/react

## React

### Provider

```tsx
import { PermixProvider } from 'permix/react'

import { permix } from './lib/permix'

export function App() {
  return (
    <PermixProvider permix={permix}>
      <AppRoutes /> {/* gated on isReady, see below */}
    </PermixProvider>
  )
}
```

### Setup after auth

```ts
// e.g. in the auth effect, once the session has loaded (guests too: all-false rules)
permix.setup(rulesFor(session))
```

Until `setup()` (or `PermixHydrate`) runs, every `check` — including `<Check>` — throws `PermixNotReadyError`, so a `<Routes />` that renders before the session loads crashes. Gate the tree on `isReady`:

```tsx
function AppRoutes() {
  const { isReady } = usePermissions() // see "Hook" below
  return isReady ? <Routes /> : <Spinner />
}
```

### Hook (wrap once)

```ts
// hooks/use-permissions.ts
import { usePermix } from 'permix/react'

import { permix } from '../lib/permix'

export function usePermissions() {
  return usePermix(permix)
}
```

```tsx
function EditButton({ post }) {
  const { check, isReady } = usePermissions()

  if (!isReady) return null

  if (!check('post.update', post)) return null

  return <button>Edit</button>
}
```

Pass the **same** `permix` instance to `PermixProvider` and `usePermix`. Checks always run against the provider's instance; the `usePermix` argument only provides types.

### Declarative `Check` component

```ts
import { createComponents } from 'permix/react'

export const { Check } = createComponents(permix)
```

```tsx
<Check path="post.create" otherwise={<span>Denied</span>}>
  <CreateForm />
</Check>
```

```tsx
<Check path="post.update" data={post} reverse>
  Hidden when allowed; shown when denied
</Check>
```

`data` is typed from the action at `path` in every framework's `Check`: required when the action has `required: true`, optional with only a `type`, a type error when the action has no `type`. Like `check`, `<Check>` throws `PermixNotReadyError` before `setup()`/`hydrate()` — it does not render `otherwise` while loading, so gate it on `isReady`.

### SSR

Use `PermixHydrate` + call `setup` again on the client for function rules — see **SSR and hydration** below.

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

`usePermix(permix)` from `permix/vue` returns `{ check, isReady }` (same `setup` / `check` flow as React). `isReady` is a `ComputedRef`: `isReady.value` in `<script>`, auto-unwrapped as `isReady` in the template.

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

`createComponents(permix)` returns a typed `Check` (`path`, `data`, `reverse`, default + `otherwise` slots). For SSR, wrap the app in `<PermixHydrate :state="state">` inside `PermixProvider`, then `setup()` on the client (see **SSR and hydration**).

## Nuxt

Docs: https://permix.letstri.dev/docs/integrations/nuxt

`permix/nuxt` is a Nuxt module — don't wire `permix/vue` by hand in a Nuxt app. Rules live in `shared/permix.ts` as a function of a JSON-serializable **context**; `server/permix.ts` returns that context per request. The browser re-runs the same rules with the context, so function rules work on the client without a separate client `setup`.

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

Auto-imports: `usePermix(name?)` → `{ check, isReady, error, permix }` (`check` returns `false` until ready, never throws; `isReady` = loading finished, even if it failed; `error` = the load `Error` or `null` — set when `server/permix.ts` threw, `/_permix` failed or the rules threw, cleared by a successful refresh), `refreshPermix()` (call after login/logout; re-checks the current page rule; on a load error denies every check, sets `error` and rethrows), `<PermixCheck path :data reverse instance>` (`path`/`instance` typed from `shared/permix`), `definePageMeta({ permix: 'post.create' | { path, instance?, redirect? } })` (denied → 403 error page, also on client navigation); on the server `requirePermission(event, path, data?)` (403), `getPermix(event, name?)`, `getPermixContext(event)`.

Extra instances: one file per instance in `shared/permix/<name>.ts` (`index.ts` = default), all fed the same context. `_`-prefixed, `*.test.*`, `*.spec.*` and `*.d.ts` files are skipped.

Pitfalls:

- `import { definePermix } from 'permix/nuxt'` fails the build — Nuxt forbids importing a module entry from runtime code; use `permix/nuxt/define`.
- Never put secrets in the context: it is sent to the browser.
- `prerender` / `swr` / `isr` / `cache` / `ssr: false` pages render without permissions and load them from `/_permix` after hydration — gate their UI on `isReady`.
- Don't protect pages behind `prerender` / `swr` / `isr` / `cache` rules: their HTML is shared, so the server can't enforce `definePageMeta({ permix })` there. Guard data with `requirePermission` in server routes.
- Needs a server: with `nuxt generate` / static hosting every check denies.
- `permix.endpoint` is build-time (the Nitro route is fixed at build); there is no runtime config override.
- With auto-imports off, import server helpers from `permix/nuxt/server`.

## Solid

Docs: https://permix.letstri.dev/docs/integrations/solid

Provider, `usePermix`, `createComponents` and `PermixHydrate` from `permix/solid` (Solid 2, needs `@solidjs/web`; `permix/solid/v1` for Solid 1, same API). `isReady` is an accessor: `isReady()`. Like React, `usePermix` / `createComponents` take the instance (or anything with `$inferDefinition`) for types, or the definition as a type argument: `usePermix<Definition>()`.

Don't copy React's early returns (`if (!isReady) return null`): a Solid component body runs once, so the check never re-runs. Keep conditions in JSX:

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

Requires Svelte 5. Provider + hooks from `permix/svelte`; mirror the React steps above.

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

`usePermix(permix)` returns `{ check, isReady }` where `isReady` is a reactive getter — access it as `permissions.isReady` (don't destructure). `createComponents(permix)` returns a typed `Check` component that uses `children` / `otherwise` snippets. `permix/svelte` has no standalone `Check` export — always create it with `createComponents`.

## UX guidelines

- Show loading or skeleton while `!isReady` — `check` (and `<Check>`) **throws** `PermixNotReadyError` before `setup()`/`hydrate()` in React, Vue, Solid and Svelte. Gate on `isReady`, or hydrate first. (Only Nuxt's `check`/`<PermixCheck>` return `false` instead.)
- Hide destructive actions when denied; prefer disabling with tooltip only if you explain why.
- Keep permission strings in sync with server middleware paths.

## SSR and hydration

Docs: https://permix.letstri.dev/docs/guide/hydration

Send a JSON snapshot of booleans to the browser so the first paint can respect permissions without re-fetching policy on the client.

### Server

```ts
permix.setup(serverRules)

const state = permix.dehydrate()
// { post: { create: true, read: false } } — functions evaluated once without data
```

Pass `state` to the client (embed in HTML, RSC payload, loader data, etc.).

### Client

```ts
permix.hydrate(state)
// isReady() is still FALSE — hydrate only restores booleans
```

Function-based rules are **lost** in JSON (dehydration calls functions with no data; missing required data → `false`).

**Always call `setup` again on the client** with full rules (including closures):

```ts
permix.hydrate(serverState)
permix.setup(clientRulesForUser) // restores functions + sets ready
```

Skipping client `setup` after hydrate leaves dynamic/ReBAC checks wrong.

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

The `PermixHydrate` type argument is optional (React and Solid); it checks `state` against the definition.

Run client `permix.setup(...)` where you restore the session (e.g. after `PermixHydrate` mounts or in the same auth effect).

**`setup()` wins over re-hydration.** `PermixHydrate` (React, Vue, Svelte, Solid) only hydrates while the instance is not ready: a new `state` before `setup()` hydrates again, but once `setup()` has run, `state` changes (new loader data, router context, refetch) are ignored, so function rules are never replaced with booleans. To change permissions later, call `setup()` again — key it on the session, not on the state. Run it once the session has loaded, **including for guests** (`rulesFor(null)`): skipping `setup()` on logout leaves the previous user's rules in place, because `PermixHydrate` no longer applies the new `state`:

```tsx
useEffect(() => {
  if (!isSessionLoading) permix.setup(rulesFor(session)) // `session` may be `null`
}, [session, isSessionLoading])
```

If the instance is already set up when the page hydrates, `PermixHydrate` still renders the hydration pass from `state` (what the server rendered, so the markup matches), then switches to the `setup()` rules.

A direct `permix.hydrate()` call (e.g. in a TanStack Start root `beforeLoad`) still always replaces the rules, so follow it with `setup()`.

During SSR, `PermixHydrate` hydrates a render-local instance, so concurrent requests never share state. On the server, read permissions through `usePermix` / `Check`, not a direct `permix.check()` on the module-level instance.

If the same tree renders on the server, use a per-request instance there — a module-level instance is shared across concurrent requests.

### Next.js / TanStack Start / React Router

Use framework helpers from `permix/next`, `permix/tanstack-start` or `permix/react-router` when available — they wire dehydrate/hydrate into the framework data flow.

In Next.js, `'use client'` providers still render on the server, so don't create the client instance at module level. Create it with `useState(() => createPermix<D>())` inside the provider (one per request during SSR, one per tab in the browser) and pass it to `PermixProvider`. In client components, call `usePermix<PermissionsDefinition>()` / `createComponents<PermissionsDefinition>()` with the definition type from a shared `lib/permix.ts` (types only, no server imports): checks read the instance from the nearest `PermixProvider`, so client code never imports the server helper. Never `setup()` a module-level core instance in client components.

In TanStack Start, `permix.get(context)` only works in server functions and server routes. To check inside `beforeLoad`/`loader`, put a core instance on the **router context** in `getRouter()` (`context: { permix }`), type it with `createRootRouteWithContext`, hydrate it in the root route's `beforeLoad`, then call `context.permix.check(...)` in any child route. Passing only the context type without the runtime value leaves `context.permix` undefined. `beforeLoad` also runs for hover/intent **preloads**: skip the hydrate when `preload` is true (`beforeLoad: async ({ context, preload }) => { if (preload) return … }`), and on the client re-apply `setup()` with the full rules after each hydrate, since hydrating replaces function rules with booleans. Server functions are protected with `checkMiddleware` (see [server.md](server.md)).

In React Router (v8), add `permix.setupMiddleware(...)` to the root route's `middleware` export (its callback gets `{ request, context, params, url, pattern }`), guard routes with `permix.checkMiddleware('post.create')` in their `middleware` export, and use `permix.checkOrThrow({ request, context }, 'post.update', post)` in loaders/actions for data checks. Denials throw `data('Forbidden', { status: 403 })` for the route `ErrorBoundary`; `onForbidden` must throw synchronously (e.g. `throw redirect()`); a named function declaration that conditionally throws is fine, an `async` callback is a type error and a returned promise throws `PermixError`. The root loader returns `permix.dehydrate(context)`; the root component creates the client instance in `useState`, wraps `<Outlet />` in `PermixProvider` + `PermixHydrate`, and calls `setup()` with the full rules. Server middleware only runs on client navigations when a route on the page has a `loader`, so give guarded routes one (`return null`, not `undefined`). Guard missing records with a `404` before `checkOrThrow` in actions too, return only the session fields the rules need from the root loader, and keep `usePermix`/`Check` out of the root `ErrorBoundary` (no `PermixProvider` there). For data/SPA mode, set a client instance on `permix.context` in `createBrowserRouter({ getContext })` and use the same instance in `PermixProvider`. In framework mode with `clientMiddleware`/`clientLoader`, pass `getContext` to `<HydratedRouter>` in `entry.client.tsx` and set `permix.context` to the **same browser instance** that `App` hydrates and `setup()`s, or client middleware checks a different, never-ready instance. Keep one browser singleton (e.g. `lib/permix.client.ts`) and pick it in the root: `useState(() => typeof window === 'undefined' ? createPermix<D>() : browserPermix)` — still one instance per request on the server. Don't store the instance on `request`; use `context`.

TanStack Start bundle caveat: if the `setupMiddleware()` callback imports server-only code (auth library, DB client, `node:` builtins), those imports leak into the client bundle — Start only strips `.server()` bodies it sees in app source, not the one hidden inside the library. Use `createMiddleware().server(permix.createSetupHandler(callback))` in `src/start.ts` instead; same behavior, but the boundary is visible to the compiler and the callback gets pruned.

Docs:

- https://permix.letstri.dev/docs/integrations/next
- https://permix.letstri.dev/docs/integrations/tanstack-start
- https://permix.letstri.dev/docs/integrations/react-router

### Flow diagram

```text
Server: setup(rules) → dehydrate() → send state
Client: hydrate(state) → setup(fullRules) → isReady() → check() / usePermix
```

### Pitfalls

| Issue | Cause |
| --- | --- |
| UI stuck not ready | `hydrate` without follow-up `setup` |
| Wrong dynamic checks | Relying on dehydrated booleans only |
| Mismatch server/client | Different schemas or missing actions in client `setup` |
| Function rules stop working after navigation/refetch | A direct `permix.hydrate()` (e.g. root `beforeLoad`) replaced them; call `setup()` right after it. (`PermixHydrate` ignores new `state` once `setup()` ran.) |
| Permissions stale after sign-in/out | `PermixHydrate` ignores new `state` after `setup()`; call `setup()` again with the new session's rules |
| `PermixNotReadyError` on first render | `<Check>`/`check` rendered before `setup()`/`hydrate()`; gate on `isReady` |

For static-only permissions (all booleans), dehydrate + hydrate + `setup` with the same booleans is enough; still call `setup` to mark ready.

## Examples in the Permix repo

- React: https://github.com/letstri/permix/tree/main/examples/react
- Vue: https://github.com/letstri/permix/tree/main/examples/vue
- Solid: https://github.com/letstri/permix/tree/main/examples/solid
- Svelte: https://github.com/letstri/permix/tree/main/examples/svelte
- Next.js (SSR): https://github.com/letstri/permix/tree/main/examples/next
- Nuxt: https://github.com/letstri/permix/tree/main/examples/nuxt
- Role templates: https://github.com/letstri/permix/tree/main/examples/role-based
- ReBAC: https://github.com/letstri/permix/tree/main/examples/rebac
