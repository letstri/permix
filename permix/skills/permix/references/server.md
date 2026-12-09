# Permix — server middleware

Authorization must run on the server; client checks = UX only.

Docs: https://permix.letstri.dev/docs/integrations (one page per adapter)

## Pattern

Import `createPermix` from the framework subpath, not bare `permix`. Same `D` schema shape as client. Every adapter: **set up** per-request instance from authenticated user, then **check** a path before handler. Express:

```ts
import { createPermix } from 'permix/express'

const permix = createPermix<{
  post: [
    { name: 'create'; type: Post },
    { name: 'read'; type: Post },
    { name: 'update'; type: Post },
  ]
}>()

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

app.post('/posts', permix.checkMiddleware('post.create'), createPostHandler)
app.put(
  '/posts/:id',
  permix.checkMiddleware((c) => c('post.read') && c('post.update')),
  updatePostHandler
)
app.delete('/posts/:id', permix.checkMiddleware('post.~all'), adminHandler) // all post rules

// instance in handlers
app.get('/posts/:id', (req, res) => {
  if (permix.getOrThrow(req).check('post.read', post)) {
    /* ... */
  }
})

// alternative setup: Rules object, e.g. from a template
app.use(permix.setupMiddleware(permix.template(adminRules)()))
```

### Setup callback and guard per adapter

`setupMiddleware` (Nest: `guard`) takes `Rules<D>` or a callback returning rules (sync/async). Callback arg per adapter:

| Adapter | Register setup | Callback arg | Guard a route |
| --- | --- | --- | --- |
| `permix/express`, `permix/node` (`req, res, next`) | `app.use(permix.setupMiddleware(cb))` | `{ req, res }` (no `next`: Permix calls it) | `permix.checkMiddleware(...)` before handler |
| `permix/hono` | `app.use(permix.setupMiddleware(cb))` | `{ c }` (`Context<any>`; type via `createPermix<D, AppEnv>()` or `setupMiddleware<AppEnv>(cb)`) | `permix.checkMiddleware(...)` before handler |
| `permix/fastify` | `await app.register(permix.setupMiddleware(cb, { hook? }))` | `{ request, reply }` | `{ preHandler: permix.checkMiddleware(...) }` |
| `permix/elysia` | `.onBeforeHandle(permix.setupMiddleware(cb))`; in a plugin `.onBeforeHandle({ as: 'scoped' }, ...)` | `{ context }` | `{ beforeHandle: permix.checkMiddleware(...) }` |
| `permix/server` (srvx / fetch `Request` → `Response`) | `middleware: [permix.setupMiddleware(cb)]` | `{ req }` | `permix.checkMiddleware(...)(req, next)` |
| `permix/nest` | `permix.guard(cb)` (`APP_GUARD` or `@UseGuards`) | `{ req, context }` | `@permix.Check(...)` |
| `permix/react-router` (v8) | root route `middleware` export | `{ request, context, params, url, pattern }` | `checkMiddleware` in route `middleware`; `checkOrThrow({ request, context }, ...)` in loaders/actions |
| `permix/tanstack-start` | `createStart({ requestMiddleware: [...] })` | `{ request }` | `createServerFn().middleware([permix.checkMiddleware(...)])` |
| `permix/trpc`, `permix/orpc` | `setupContext(rules)` in base procedure (rules only, no callback) | — | `.use(permix.checkMiddleware(...))` |

`.contextKey('name')` (express, node, hono, fastify, elysia, nest, server) **returns a new, independent factory** with that key; original keeps its own (default unique `Symbol('permix')`). Hooks don't carry over: call `.contextKey()` first, register hooks on returned factory.

### Guard routes

Denied → `403` `{ error: 'Forbidden' }` by default. Customize via `onForbidden` in `createPermix` options: Express/Node/Fastify send response yourself or throw; Hono/`permix/server` return a `Response` (`undefined`/non-`Response` → default 403). Other adapters below.

### Fastify (`permix/fastify`, Fastify >= 5.3)

No `app.use` in Fastify 5. Register plugin, check in `preHandler`:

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

Default: rules resolve in app-wide `onRequest` hook — before route-level `onRequest` hooks and body parsing. Route-level auth (`onRequest: [app.authenticate]`, e.g. `@fastify/jwt`) or rules needing `request.body` → `{ hook: 'preValidation' }` (after all `onRequest`) or `{ hook: 'preHandler' }` (before route-level `preHandler` like `checkMiddleware`; register app-level `addHook('preHandler', checkMiddleware(...))` after the plugin).

### `permix/server` (srvx and other fetch handlers)

Middleware `(req: Request, next) => Response`; `onForbidden` returns `Response`.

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

`permix.guard(...)` sets up per-request instance; skips non-HTTP contexts (RPC, WebSockets, GraphQL); never denies. Enforcement = `@permix.Check(...)` (attaches own guard); `@Check` without setup guard throws `PermixNotFoundError` (fails closed).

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

- Handler-level `@Check` overrides controller-level.
- Class-level `@Check` needs setup guard global (`APP_GUARD`) or class-level (`@UseGuards` on controller, below class `@Check`); route-level guard runs too late.
- Global guards run before route/controller guards, in registration order: route-level auth guard runs **after** global Permix guard → `req.user` undefined in callback. Register auth as global guard before Permix guard.
- `onForbidden` must throw (default `ForbiddenException`).
- Entity checks in handler after loading resource: `permix.getOrThrow(req).check('post.update', post)`.

### tRPC (`permix/trpc`) / oRPC (`permix/orpc`)

`setupContext(rules)` returns `{ permix: instance }` (or `{ [contextKey]: instance }`) to merge into procedure context; build rules from your context first.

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

- Denials throw `TRPCError` / `ORPCError`, code `FORBIDDEN`, by default.
- `onForbidden` must **throw** or **return `next()`'s result** (let call through). Any other return incl. `undefined` → default `FORBIDDEN` error (and type error).
- `onForbidden` params: `path` = **permission** path (`'post.create'`; `null` for callback checks), `data`, `procedurePath` (tRPC `'posts.create'`, oRPC `['posts', 'create']`); plus tRPC `ctx`, `type`, `input`, `meta`, `signal` / oRPC `context`, `input`, `procedure`, `signal`, `errors`. Type `ctx`/`context` (and meta) via `createPermix<D, Context, Meta>({ onForbidden })`; else `ctx` = `Record<string, unknown>`.
- `.contextKey('name')` **returns new, independent factory** (same options, literal key type); original unchanged; hooks don't carry over → call first. Type custom-key factory as `TrpcPermix<D, 'name'>` / `OrpcPermix<D, 'name'>`.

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

- Denial throws `PermixForbiddenError` (`status: 403`) → caller gets `403`. Redirect instead: `createPermix<D>({ onForbidden: ({ path }) => { throw redirect({ to: '/login' }) } })`; `onForbidden` returning without throwing → `PermixForbiddenError` still thrown.
- `get`/`getOrThrow(context)` only in server functions/routes; `beforeLoad`/`loader` use router-context instance ([frontend.md](frontend.md)).
- Setup callback imports server-only code → `createMiddleware().server(permix.createSetupHandler(cb))` so it's stripped from client bundle.
- `checkMiddleware(...)` is **function** middleware: `createServerFn().middleware([...])` or `createStart({ functionMiddleware: [...] })`, not `requestMiddleware`.
- `.contextKey('name')` returns new, independent helper (default key `'__permix'`); hooks don't carry over → call first.

### Hooks

Register `permix.hook(...)` once on the factory. Each request's instance forwards `setup`, `ready`, `check` to it → `setup`/`ready` fire once per request; `hookOnce` fires for first request only. Same for module-scope `permix/next` hooks, except in its route handlers/server actions, where `setup`/`ready` fire every call.

```ts
permix.hook('check', ({ path, data }) => {
  logger.debug({ path, data }, 'permission check')
})
```

## Package subpaths

Adapters in table above: import from their subpath. Also:

| Framework | Import |
| --- | --- |
| Next.js | `permix/next` (see below) |
| Nuxt | `permix/nuxt` module; server utils auto-imported or from `permix/nuxt/server` (see below) |
| Effect | `permix/effect` (v4; `permix/effect/v3` for Effect v3). Errors have `_tag` → `Effect.catchTag('PermixRuleNotDefinedError', …)`; several instances → literal ids `createPermix<D, 'admin'>({ id: 'admin' })` so missing layer = type error — see integration docs |
| Better Auth roles | `permix/better-auth` (`createRoleRules`) — not middleware; use with any adapter |

**Drizzle has no middleware.** `permix/drizzle` (Drizzle v1) / `permix/drizzle/legacy` (v0) generate a definition from your schema. On server pass that type to a server adapter instead of Drizzle's own `createPermix`:

```ts
import type { DrizzleDefinition } from 'permix/drizzle'
import { createPermix } from 'permix/hono'

type D = DrizzleDefinition<typeof schema> // or DrizzleDefinition<typeof schema, ['read', 'write']>
const permix = createPermix<D>()
```

Effect, Drizzle = optional peer deps; follow https://permix.letstri.dev/docs/integrations/effect and https://permix.letstri.dev/docs/integrations/drizzle, don't invent middleware patterns.

## Nuxt (`permix/nuxt`) on the server

Module sets up instances per request from `server/permix.ts` (module setup: [frontend.md](frontend.md)). No `checkMiddleware`: pages → `definePageMeta({ permix: 'post.create' })`; server routes → server utils (auto-imported; else `import { ... } from 'permix/nuxt/server'`):

```ts
// server/api/posts.post.ts
export default defineEventHandler(async (event) => {
  await requirePermission(event, 'post.create') // throws 403 (also when not ready)
  const permix = await getPermix(event) // default instance; getPermix(event, 'name') for others
  const context = await getPermixContext(event) // what server/permix.ts returned
})
```

Fails closed: `server/permix.ts` (or rules) throws → error logged once per request, `getPermix` returns instance denying every check, `requirePermission` throws 403 (not 500). Only `getPermixContext` rejects with resolver's error. `/_permix` answers `{ denied: true }` → browser denies, sets `usePermix().error`.

## Better Auth

Better Auth authenticates; Permix authorizes. No Better Auth plugin: resolve session inside adapter's `setupMiddleware` callback → per-request rules.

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

Roles from Better Auth `admin` / `organization` plugins (`createAccessControl`): pass same `ac` + roles to `createRoleRules`:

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

- `roleRules(role)` → booleans for every statement action; allowed when **any** role allows.
- Comma-separated roles (`'admin, member'`, trimmed like organization plugin) and arrays work. Unknown roles, `null`, `undefined`, roles without `statements` object → deny all, never throw. Empty values use `defaultRole` when set.
- `admin({ adminUserIds })` users bypass roles in Better Auth; `createRoleRules` doesn't know them — handle in own rules.
- Dynamic roles (`dynamicAccessControl`): `auth.api.listOrgRoles` needs caller's role to have `ac.read` and throws like `getActiveMember` → members without it lose custom roles. Prefer loading rows server-side after member loaded (no member → `roleRules(null)`):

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

- Data-aware rules: spread result, override actions (`MergePermix` for the definition).
- Client: same `rulesFor(session)` from `authClient.useSession()` (or `roleRules(member?.role)` from `authClient.useActiveMember()`), `setup()` after `PermixHydrate`. Skip `setup()` while `isPending`, else denies everything until data loads.
- SPAs whose rules need server-only data: `customSession` can return `permissions: permix.dehydrate()`. Booleans only, recomputed every session fetch, stale until session refetches.
- Never `setup()` a module-level instance on server.

Docs: https://permix.letstri.dev/docs/integrations/better-auth

## Next.js (`permix/next`)

Pass a rules function to `createPermix` in a server-only file. While rendering it runs once per request, first time anything checks; helper methods become async:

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

- `createPermix<D>()` without rules function = sync API (`setup()` + `check(): boolean`). Works only while rendering, only in the component that called `setup()`: layouts/pages render in parallel, layout doesn't re-render on client navigations → `PermixNotReadyError`. Route handlers/server actions: every call gets a new instance, so `setup()` then `check()` in same handler still throws → use rules function.
- Never call the helper inside its own rules function: rejects with `PermixError` (would wait on itself). Read session directly there.
- Route handlers/server actions: React `cache()` not request-scoped → each call sets up new instance (reruns rules function, fires `setup`/`ready` again); `await permix.get()` once for several checks.
- Keep `lib/permix.ts` (definition types) free of server imports so client components can import its types.

## Checklist

- [ ] Per-request setup **before** check: `setupMiddleware` before `checkMiddleware`; tRPC/oRPC `setupContext` in base procedure before `.use(checkMiddleware(...))`; Nest `permix.guard(...)` global or below `@Check`
- [ ] `.contextKey()` (if used) returns the factory you register middleware + hooks on
- [ ] Rules from authenticated user (`req.user`, session, RPC context), not client headers alone; auth runs before Permix setup
- [ ] Entity checks pass resource data when action has `type` / `required: true`
- [ ] Same paths as frontend (`post.update`, not ad-hoc strings)
