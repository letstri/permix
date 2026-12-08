# Permix — server middleware

Authorization must run on the server. Client checks are UX only.

Docs: https://permix.letstri.dev/docs/integrations (one page per adapter)

## Pattern

Import `createPermix` from the framework subpath, not bare `permix`. Every adapter has the same two steps: **set up** a per-request instance from the authenticated user, then **check** a path before the handler.

```ts
import { createPermix } from 'permix/express'

const permix = createPermix<{
  post: [
    { name: 'create'; type: Post },
    { name: 'read'; type: Post },
    { name: 'update'; type: Post },
  ]
}>()
```

### Setup callback and guard per adapter

`setupMiddleware` (Nest: `guard`) accepts a `Rules<D>` object or a callback returning rules (sync or async). The callback argument differs per adapter:

| Adapter | Register setup | Callback arg | Guard a route |
| --- | --- | --- | --- |
| `permix/express`, `permix/node` | `app.use(permix.setupMiddleware(cb))` | `{ req, res }` (no `next`: Permix calls it) | `permix.checkMiddleware(...)` before the handler |
| `permix/hono` | `app.use(permix.setupMiddleware(cb))` | `{ c }` (`Context<any>`; type it with `createPermix<D, AppEnv>()` or `setupMiddleware<AppEnv>(cb)`) | `permix.checkMiddleware(...)` before the handler |
| `permix/fastify` | `await app.register(permix.setupMiddleware(cb, { hook? }))` | `{ request, reply }` | `{ preHandler: permix.checkMiddleware(...) }` |
| `permix/elysia` | `.onBeforeHandle(permix.setupMiddleware(cb))`; in a plugin `.onBeforeHandle({ as: 'scoped' }, ...)` | `{ context }` | `{ beforeHandle: permix.checkMiddleware(...) }` |
| `permix/server` (srvx / fetch) | `middleware: [permix.setupMiddleware(cb)]` | `{ req }` | `permix.checkMiddleware(...)(req, next)` |
| `permix/nest` | `permix.guard(cb)` (`APP_GUARD` or `@UseGuards`) | `{ req, context }` | `@permix.Check(...)` |
| `permix/react-router` | root route `middleware` export | `{ request, context, params, url, pattern }` | `checkMiddleware` in route `middleware`; `checkOrThrow({ request, context }, ...)` in loaders/actions |
| `permix/tanstack-start` | `createStart({ requestMiddleware: [...] })` | `{ request }` | `createServerFn().middleware([permix.checkMiddleware(...)])` |
| `permix/trpc`, `permix/orpc` | `setupContext(rules)` in a base procedure (rules only, no callback) | — | `.use(permix.checkMiddleware(...))` |

In `permix/express`, `node`, `hono`, `fastify`, `elysia`, `nest` and `server`, `.contextKey('name')` **returns a new, independent factory** with that key; the original keeps its own key (a unique `Symbol('permix')` by default). Hooks don't carry over: call `.contextKey()` first, then register hooks on the factory it returns.

### Attach rules per request (Express)

```ts
app.use(
  permix.setupMiddleware(async ({ req }) => {
    const user = req.user
    return {
      post: {
        create: !!user,
        read: true,
        update: (post) => !!user && post?.authorId === user.id, // data is optional
      },
    }
  })
)
```

### Guard routes

```ts
app.post('/posts', permix.checkMiddleware('post.create'), createPostHandler)

app.put(
  '/posts/:id',
  permix.checkMiddleware((c) => c('post.read') && c('post.update')),
  updatePostHandler
)

app.delete(
  '/posts/:id',
  permix.checkMiddleware('post.~all'), // example: require all post rules
  adminHandler
)
```

Denied requests default to `403` with `{ error: 'Forbidden' }`. Customize with `onForbidden` in `createPermix` options (Express/Node/Fastify: send the response yourself, or throw; Hono/`permix/server`: return a `Response` — `undefined` or any non-`Response` value sends the default 403). Other adapters' rules are in their sections below.

### Access instance in handlers

```ts
app.get('/posts/:id', (req, res) => {
  const p = permix.getOrThrow(req)
  if (p.check('post.read', post)) {
    /* ... */
  }
})
```

### Fastify (`permix/fastify`, Fastify >= 5.3)

`app.use` isn't available in Fastify 5. Register the plugin and check in `preHandler`:

```ts
import { createPermix } from 'permix/fastify'

const permix = createPermix<D>()

await app.register(
  permix.setupMiddleware(({ request }) => ({
    post: { create: !!request.user, read: true },
  }))
)

app.post(
  '/posts',
  { preHandler: permix.checkMiddleware('post.create') },
  handler
)
```

The plugin resolves rules in an app-wide `onRequest` hook by default, before route-level `onRequest` hooks and before the body is parsed. When auth is route-level (`onRequest: [app.authenticate]`, e.g. `@fastify/jwt`) or rules need `request.body`, pass `{ hook: 'preValidation' }` (after all `onRequest` hooks) or `{ hook: 'preHandler' }` (before route-level `preHandler` such as `checkMiddleware`; add any app-level `addHook('preHandler', checkMiddleware(...))` after registering the plugin):

```ts
await app.register(
  permix.setupMiddleware(({ request }) => rulesFor(request.user), {
    hook: 'preValidation',
  })
)
```

### `permix/server` (srvx and other fetch handlers)

Middleware is `(req: Request, next) => Response`; `onForbidden` returns a `Response`.

```ts
import { createPermix } from 'permix/server'
import { serve } from 'srvx'

const permix = createPermix<D>({
  onForbidden: () => Response.json({ error: 'No access' }, { status: 403 }),
})

serve({
  middleware: [
    permix.setupMiddleware(async ({ req }) => rulesFor(await getSession(req))),
  ],
  fetch(req) {
    return permix.checkMiddleware('post.create')(req, () =>
      Response.json({ ok: true })
    )
  },
})
```

### NestJS (`permix/nest`)

`permix.guard(...)` sets up the per-request instance (it skips non-HTTP contexts — RPC, WebSockets, GraphQL — and never denies). Enforcement comes from `@permix.Check(...)`, which attaches its own guard; a `@Check` without the setup guard throws `PermixNotFoundError` (fails closed).

```ts
import { APP_GUARD } from '@nestjs/core'
import { createPermix } from 'permix/nest'

const permix = createPermix<{
  post: ['create', 'read', 'update']
}>()

// module providers — global setup guard
{
  provide: APP_GUARD,
  useValue: permix.guard(({ req }) => ({
    post: { create: !!req.user, read: true, update: !!req.user },
  })),
}

@Get()
@permix.Check('post.read')
@permix.Check('post.update') // stacked @Check: ALL must pass (AND)
findAll() {}

// per-route setup guard instead of global: @Check goes ABOVE @UseGuards
@Post()
@permix.Check('post.create')
@UseGuards(permix.guard(rules))
create() {}
```

- A handler-level `@Check` overrides a controller-level one.
- A class-level `@Check` needs the setup guard to be global (`APP_GUARD`) or class-level (`@UseGuards` on the controller, below the class `@Check`); a route-level guard runs too late.
- Global guards run before route/controller guards and in registration order: a route-level auth guard runs **after** a global Permix guard, so `req.user` is undefined in its callback. Register auth as a global guard before the Permix guard.
- `onForbidden` must throw (default: `ForbiddenException`).
- Entity checks run in the handler after the resource is loaded: `permix.getOrThrow(req).check('post.update', post)`.

### tRPC (`permix/trpc`) / oRPC (`permix/orpc`)

`setupContext(rules)` returns `{ permix: instance }` (or `{ [contextKey]: instance }`) to merge into the procedure context; build the rules from your own context first.

```ts
// tRPC
const protectedProcedure = t.procedure.use(({ ctx, next }) =>
  next({ ctx: permix.setupContext(rulesFor(ctx.user)) })
)
export const createPost = protectedProcedure
  .use(permix.checkMiddleware('post.create'))
  .mutation(({ ctx }) => {
    /* ctx.permix.check('post.update', post) for entity checks */
  })

// oRPC
const base = os
  .$context<{ user: User | null }>()
  .use(({ context, next }) =>
    next({ context: permix.setupContext(rulesFor(context.user)) })
  )
export const createPost = base
  .use(permix.checkMiddleware('post.create'))
  .handler(() => {})
```

- Denials throw `TRPCError` / `ORPCError` with code `FORBIDDEN` by default.
- `onForbidden` must **throw** or **return `next()`'s result** (to let the call through). Any other return value — including `undefined` — falls back to the default `FORBIDDEN` error (and is a type error).
- `onForbidden` params: `path` is the **permission** path (`'post.create'`, `null` for callback checks) plus `data`; the procedure path is `procedurePath` (tRPC: `'posts.create'`, oRPC: `['posts', 'create']`). It also gets tRPC's `ctx`, `type`, `input`, `meta`, `signal` / oRPC's `context`, `input`, `procedure`, `signal`, `errors`. Type `ctx`/`context` (and meta) with extra type arguments: `createPermix<D, Context, Meta>({ onForbidden })`; without them `ctx` is `Record<string, unknown>`.
- `.contextKey('name')` **returns a new, independent factory** (same options, literal key type) and leaves the original unchanged. Hooks don't carry over: call `.contextKey()` first. Type a custom-key factory as `TrpcPermix<D, 'name'>` / `OrpcPermix<D, 'name'>`.

### TanStack Start (`permix/tanstack-start`)

```ts
// src/start.ts — global request middleware
export const startInstance = createStart(() => ({
  requestMiddleware: [
    permix.setupMiddleware(async ({ request }) =>
      rulesFor(await getSession(request))
    ),
  ],
}))

// server functions
export const createPost = createServerFn({ method: 'POST' })
  .middleware([permix.checkMiddleware('post.create')])
  .handler(() => {})

export const updatePost = createServerFn({ method: 'POST' }).handler(
  async ({ context }) => {
    const post = await loadPost()
    if (!permix.getOrThrow(context).check('post.update', post))
      throw new Error('Forbidden')
  }
)
```

- Denial throws `PermixForbiddenError` (`status: 403`) → the caller gets a `403`. To redirect instead: `createPermix<D>({ onForbidden: ({ path }) => { throw redirect({ to: '/login' }) } })`; if `onForbidden` returns without throwing, `PermixForbiddenError` is still thrown.
- `get`/`getOrThrow(context)` only work in server functions and server routes; `beforeLoad`/`loader` use a router-context instance (see [frontend.md](frontend.md)).
- If the setup callback imports server-only code, use `createMiddleware().server(permix.createSetupHandler(cb))` so it's stripped from the client bundle.
- `checkMiddleware(...)` is a **function** middleware: use it in `createServerFn().middleware([...])` or `createStart({ functionMiddleware: [...] })`, not `requestMiddleware`.
- `.contextKey('name')` returns a new, independent helper (default key `'__permix'`); hooks don't carry over, so call it first.

### Hooks

Register `permix.hook(...)` once on the factory. Each request's instance forwards `setup`, `ready` and `check` to it, so `setup`/`ready` fire once per request; `hookOnce` fires for the first request only. Same for `permix/next` hooks registered at module scope, except in its route handlers and server actions, where `setup`/`ready` fire on every call.

```ts
permix.hook('check', ({ path, data }) => {
  logger.debug({ path, data }, 'permission check')
})
```

## Package subpaths

| Framework | Import |
| --- | --- |
| Express | `permix/express` |
| Hono | `permix/hono` |
| Fastify | `permix/fastify` |
| NestJS | `permix/nest` |
| tRPC | `permix/trpc` |
| oRPC | `permix/orpc` |
| Generic HTTP | `permix/node` (`req, res, next`) or `permix/server` (fetch `Request` → `Response`) |
| React Router (v8) | `permix/react-router` |
| TanStack Start | `permix/tanstack-start` |
| Next.js | `permix/next` (see below) |
| Nuxt | `permix/nuxt` module; server utils auto-imported or from `permix/nuxt/server` (see below) |
| Elysia | `permix/elysia` |
| Effect | `permix/effect` (v4; `permix/effect/v3` for Effect v3). Errors have `_tag` → `Effect.catchTag('PermixRuleNotDefinedError', …)`; for several instances use literal ids `createPermix<D, 'admin'>({ id: 'admin' })` so a missing layer is a type error — see integration docs |
| Better Auth roles | `permix/better-auth` (`createRoleRules`) — not middleware; use with any adapter above |

Use the same `D` schema shape as the client instance.

**Drizzle has no middleware.** `permix/drizzle` (Drizzle v1) / `permix/drizzle/legacy` (v0) generate a definition from your schema. On the server, pass that type to a server adapter instead of using Drizzle's own `createPermix`:

```ts
import type { DrizzleDefinition } from 'permix/drizzle'
import { createPermix } from 'permix/hono'

type D = DrizzleDefinition<typeof schema> // or DrizzleDefinition<typeof schema, ['read', 'write']>
const permix = createPermix<D>()
```

Effect and Drizzle are optional peer dependencies; follow https://permix.letstri.dev/docs/integrations/effect and https://permix.letstri.dev/docs/integrations/drizzle rather than inventing middleware patterns.

## Nuxt (`permix/nuxt`) on the server

The module sets up instances per request from `server/permix.ts` (see [frontend.md](frontend.md) for the module setup). There is no `checkMiddleware`: protect pages with `definePageMeta({ permix: 'post.create' })` and server routes with the server utils (auto-imported; `import { ... } from 'permix/nuxt/server'` with auto-imports off):

```ts
// server/api/posts.post.ts
export default defineEventHandler(async (event) => {
  await requirePermission(event, 'post.create') // throws 403 (also when not ready)
  const permix = await getPermix(event) // default instance; getPermix(event, 'name') for others
  const context = await getPermixContext(event) // what server/permix.ts returned
})
```

Fails closed: when `server/permix.ts` (or the rules) throws, the error is logged once per request, `getPermix` returns an instance that denies every check, and `requirePermission` throws 403 — not 500. Only `getPermixContext` rejects with the resolver's error. `/_permix` answers `{ denied: true }`, so the browser denies and sets `usePermix().error`.

## Better Auth

Better Auth authenticates; Permix authorizes. There is no Better Auth plugin: resolve the session inside the adapter's `setupMiddleware` callback, so each request gets its own rules.

```ts
// lib/permix.ts — shared by server and client. A structural Session fits both
// `auth.$Infer.Session` and the client's `useSession()` type.
type Session = { user: { id: string; role?: string | null } } | null
export const rulesFor = (session: Session): Rules<D> => ({
  post: {
    create: !!session,
    update: (post) => !!session && post?.authorId === session.user.id, // guard: undefined === undefined
    delete: !!session?.user.role?.split(',').includes('admin'), // roles are comma-separated
  },
})

// server (Hono)
app.use(
  permix.setupMiddleware(async ({ c }) =>
    rulesFor(await auth.api.getSession({ headers: c.req.raw.headers }))
  )
)
```

For roles from Better Auth's `admin` / `organization` plugins (`createAccessControl`), pass the same `ac` and roles to `createRoleRules`:

```ts
import type { AccessControlDefinition } from 'permix/better-auth'
import { createRoleRules } from 'permix/better-auth'

type D = AccessControlDefinition<typeof statement> // one entity per statement resource
const roleRules = createRoleRules(ac, { owner, admin, member })

app.use(
  permix.setupMiddleware(async ({ c }) => {
    // getActiveMember THROWS (APIError) when signed out, without an active
    // organization or when not a member — catch it, or every guest request fails.
    const activeMember = await auth.api
      .getActiveMember({ headers: c.req.raw.headers })
      .catch((error) => {
        if (error instanceof APIError) return null // from 'better-auth/api'
        throw error
      })
    return roleRules(activeMember?.role)
  })
)

// admin plugin: users without a role get admin({ defaultRole }) ?? 'user'
const adminRoleRules = createRoleRules(
  defaultAc,
  { admin: adminAc, user: userAc },
  { defaultRole: 'user' }
)
adminRoleRules(session?.user.role)
```

- `roleRules(role)` returns booleans for every statement action; an action is allowed when **any** role allows it.
- Comma-separated roles (`'admin, member'`, trimmed like the organization plugin) and arrays work; unknown roles, `null`, `undefined` and roles without a `statements` object deny everything and never throw. Empty values use `defaultRole` when set.
- `admin({ adminUserIds })` users bypass roles in Better Auth; `createRoleRules` doesn't know about them — handle them in your own rules.
- Dynamic roles (`dynamicAccessControl`): `auth.api.listOrgRoles` requires the caller's role to have `ac.read` and throws like `getActiveMember`, so members without it lose their custom roles. Prefer loading the rows server-side, after the member is loaded (return `roleRules(null)` when there is none):

  ```ts
  const rows = await (
    await auth.$context
  ).adapter.findMany<{ role: string; permission: string }>({
    model: 'organizationRole',
    where: [{ field: 'organizationId', value: activeMember.organizationId }],
  })
  const dynamic = Object.fromEntries(
    rows.map((r) => [r.role, { statements: JSON.parse(r.permission) }])
  )
  return createRoleRules(ac, { owner, admin, member, ...dynamic })(
    activeMember.role
  )
  ```

- Spread the result and override actions to add data-aware rules (`MergePermix` for the definition).
- On the client, run the same `rulesFor(session)` from `authClient.useSession()` (or `roleRules(member?.role)` from `authClient.useActiveMember()`) and `setup()` after `PermixHydrate`. Skip `setup()` while `isPending`, or it denies everything until the data loads.
- For SPAs whose rules need server-only data, `customSession` can return `permissions: permix.dehydrate()`. Booleans only, recomputed on every session fetch, and stale until the session refetches.
- Never `setup()` a module-level instance on the server.

Docs: https://permix.letstri.dev/docs/integrations/better-auth

## Next.js (`permix/next`)

Pass a rules function to `createPermix` in a server-only file. While rendering it runs once per request, the first time anything checks, and the helper's methods become async:

```ts
// lib/permix.server.ts
import { createPermix } from 'permix/next'
export const permix = createPermix<PermissionsDefinition>(async () =>
  rulesFor(await getSession())
)

// app/posts/[id]/page.tsx (also route handlers and server actions)
if (!(await permix.check('post.read', post))) notFound()

// app/layout.tsx
<Providers state={await permix.dehydrate()}>

// several checks: one await, then sync
const permissions = await permix.get()
```

- `createPermix<D>()` without a rules function keeps the sync API (`setup()` + `check(): boolean`). It only works while rendering, and only in the component that called `setup()`: layouts and pages render in parallel and the layout doesn't re-render on client navigations → `PermixNotReadyError`. In route handlers and server actions every call gets a new instance, so `setup()` then `check()` in the same handler still throws; use a rules function there.
- Never call the helper inside its own rules function: it rejects with `PermixError` (it would wait for itself). Read the session directly there.
- In route handlers and server actions React `cache()` isn't request-scoped, so each call sets up a new instance (reruns the rules function, fires `setup`/`ready` again); `await permix.get()` once for several checks.
- Keep `lib/permix.ts` (definition types) free of server imports so client components can import its types.

## Templates on the server

```ts
const rules = permix.template(adminRules)()
app.use(permix.setupMiddleware(rules))
```

## Checklist

- [ ] Per-request setup runs **before** the check: `setupMiddleware` before `checkMiddleware`; tRPC/oRPC `setupContext` in a base procedure before `.use(checkMiddleware(...))`; Nest `permix.guard(...)` global or below `@Check`
- [ ] `.contextKey()` (if used) returns the factory you register middleware and hooks on
- [ ] Rules derived from the authenticated user (`req.user`, session, RPC context), not client headers alone; auth runs before Permix setup
- [ ] Entity checks pass resource data when the action has `type` / `required: true`
- [ ] Same paths as frontend (`post.update`, not ad-hoc strings)
