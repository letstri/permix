# Permix — frontend (React / Vue / Nuxt / Solid / Svelte)

Same pattern per framework subpath: one shared `permix` instance, `setup` once user known, wrap tree in provider, check in components. Docs per framework: https://permix.letstri.dev/docs/integrations/react (`/vue`, `/nuxt`, `/solid`, `/svelte`).

## React

```tsx
import { createComponents, PermixProvider, usePermix } from 'permix/react'

export const { Check } = createComponents(permix)

// auth effect, once session loaded — guests too (all-false rules)
permix.setup(rulesFor(session))

<PermixProvider permix={permix}>
  <AppRoutes />
</PermixProvider>

function AppRoutes() {
  const { isReady } = usePermix(permix)
  return isReady ? <Routes /> : <Spinner />
}

<Check path="post.update" data={post} otherwise={<span>Denied</span>}>
  <EditButton />
</Check>
```

- Pass the **same** instance to `PermixProvider` and `usePermix`. Checks always use the provider's instance; `usePermix` argument only supplies types.
- `<Check>` throws `PermixNotReadyError` like `check` — doesn't render `otherwise` while loading. `reverse` inverts.
- `Check` `data` (all frameworks) typed from the action at `path`: required with `required: true`, optional with only `type`, type error without `type`.

## Vue

`isReady` = `ComputedRef`: `isReady.value` in `<script>`, auto-unwrapped in template. `Check` from `createComponents(permix)` uses default + `#otherwise` slots.

## Nuxt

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

Client auto-imports:

- `usePermix(name?)` → `{ check, isReady, error, permix }`. `isReady`: loading finished, even if failed. `error`: load `Error` or `null` — set when `server/permix.ts` threw, `/_permix` failed or rules threw; cleared by successful refresh.
- `refreshPermix()`: call after login/logout; re-checks current page rule; on load error denies every check, sets `error`, rethrows.
- `<PermixCheck path :data reverse instance>`.
- `definePageMeta({ permix: 'post.create' | { path, instance?, redirect? } })`: denied → 403 error page, also on client navigation.

Server utils: [server.md](server.md).

Extra instances: one file each in `shared/permix/<name>.ts` (`index.ts` = default), all get same context. Skipped: `_`-prefixed, `*.test.*`, `*.spec.*`, `*.d.ts`.

Pitfalls:

- `import { definePermix } from 'permix/nuxt'` fails build — Nuxt forbids importing module entry from runtime code.
- No secrets in context: sent to browser.
- `prerender` / `swr` / `isr` / `cache` / `ssr: false` pages render without permissions, load from `/_permix` after hydration → gate UI on `isReady`.
- Don't protect pages behind `prerender` / `swr` / `isr` / `cache` rules: HTML is shared, server can't enforce `definePageMeta({ permix })`. Guard data with `requirePermission` in server routes.
- Needs a server: `nuxt generate` / static hosting → every check denies.
- `permix.endpoint` is build-time (Nitro route fixed at build); no runtime config override.

## Solid

`permix/solid` = Solid 2 (needs `@solidjs/web`); `permix/solid/v1` for Solid 1, same API. `isReady` = accessor: `isReady()`.

No React-style early returns (`if (!isReady()) return null`): component body runs once, check never re-runs. Keep conditions in JSX (`<Show when={isReady()}>`, `<Check>`).

## Svelte

Svelte 5 required. `usePermix(permix)` returns a reactive getter object: read `permissions.isReady` (don't destructure). No standalone `Check` export — `createComponents(permix)` → `Check` with `children` / `otherwise` snippets.

## SSR and hydration

Docs: https://permix.letstri.dev/docs/guide/hydration

```text
Server: setup(rules) → dehydrate() → send state (HTML, RSC payload, loader data, …)
Client: hydrate(state) → setup(fullRules) → isReady() → check() / usePermix
```

`dehydrate` calls function rules once without data (missing required data → `false`). Static-only rules still need client `setup` (same booleans) to mark ready.

`<PermixHydrate state={state}>` (Vue `:state`) goes inside `PermixProvider`; type arg optional (React, Solid) and checks `state` against the definition.

**`setup()` wins over re-hydration.** `PermixHydrate` (React, Vue, Svelte, Solid) hydrates only while instance not ready: after `setup()`, `state` changes (loader data, router context, refetch) are ignored → function rules never replaced by booleans. To change permissions later, call `setup()` again — key on session, not state. Run it once session loaded, **incl. guests** (`rulesFor(null)`): skipping on logout keeps previous user's rules:

```tsx
useEffect(() => {
  if (!isSessionLoading) permix.setup(rulesFor(session)) // `session` may be `null`
}, [session, isSessionLoading])
```

- Instance already set up at page hydration → `PermixHydrate` still renders hydration pass from `state` (matches server markup), then switches to `setup()` rules.
- Direct `permix.hydrate()` (e.g. TanStack Start root `beforeLoad`) always replaces rules → follow with `setup()`, else function rules stop working after navigation/refetch.
- During SSR `PermixHydrate` hydrates a render-local instance (concurrent requests never share state). On server read via `usePermix` / `Check`, not `permix.check()` on module-level instance.
- Same tree rendered on server → per-request instance there; module-level instance is shared across concurrent requests.

### Next.js / TanStack Start / React Router

Use helpers from `permix/next`, `permix/tanstack-start`, `permix/react-router` — they wire dehydrate/hydrate into framework data flow. Docs: https://permix.letstri.dev/docs/integrations/next (`/tanstack-start`, `/react-router`). Server side: [server.md](server.md).

**Next.js**: `'use client'` providers still render on server → no module-level client instance. Create via `useState(() => createPermix<D>())` in provider (one per request in SSR, one per tab in browser), pass to `PermixProvider`. Client components: `usePermix<PermissionsDefinition>()` / `createComponents<PermissionsDefinition>()` with definition type from shared `lib/permix.ts` (types only, no server imports); checks read instance from nearest `PermixProvider`, so client never imports server helper. Never `setup()` a module-level core instance in client components.

**TanStack Start**: `permix.get(context)` only in server functions/routes. To check in `beforeLoad`/`loader`: core instance on **router context** in `getRouter()` (`context: { permix }`), typed via `createRootRouteWithContext`, hydrated in root `beforeLoad`, then `context.permix.check(...)` in child routes. Context type without runtime value → `context.permix` undefined. `beforeLoad` also runs on hover/intent **preloads**: skip hydrate when `preload` true; on client re-`setup()` full rules after each hydrate.

**React Router (v8)**:

- Root route `middleware` export: `permix.setupMiddleware(...)` (callback gets `{ request, context, params, url, pattern }`). Guard routes: `permix.checkMiddleware('post.create')` in their `middleware`. Loaders/actions data checks: `permix.checkOrThrow({ request, context }, 'post.update', post)`.
- Denials throw `data('Forbidden', { status: 403 })` → route `ErrorBoundary`. `onForbidden` must throw synchronously (e.g. `throw redirect()`); named function declaration conditionally throwing OK; `async` callback = type error; returned promise throws `PermixError`.
- Root loader returns `permix.dehydrate(context)`; root component creates client instance in `useState`, wraps `<Outlet />` in `PermixProvider` + `PermixHydrate`, calls `setup()` with full rules.
- Server middleware runs on client navigations only when a route on the page has a `loader` → give guarded routes one (`return null`, not `undefined`).
- Actions: guard missing records with `404` before `checkOrThrow`. Root loader returns only session fields rules need. Keep `usePermix`/`Check` out of root `ErrorBoundary` (no `PermixProvider` there).
- Data/SPA mode: client instance on `permix.context` in `createBrowserRouter({ getContext })`, same instance in `PermixProvider`.
- Framework mode with `clientMiddleware`/`clientLoader`: pass `getContext` to `<HydratedRouter>` in `entry.client.tsx`, set `permix.context` to the **same browser instance** `App` hydrates and `setup()`s, else client middleware checks a different never-ready instance. One browser singleton (e.g. `lib/permix.client.ts`) picked in root: `useState(() => typeof window === 'undefined' ? createPermix<D>() : browserPermix)` — still one per request on server.
- Don't store instance on `request`; use `context`.
