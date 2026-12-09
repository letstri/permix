# Permix — server

Docs: https://permix.letstri.dev/docs/integrations/express (one page per adapter: `/hono`, `/fastify`, `/elysia`, `/node`, `/server`, `/nest`, `/trpc`, `/orpc`, `/tanstack-start`, `/react-router`, `/next`, `/nuxt`)

## Pattern

Import `createPermix` from the framework subpath, not bare `permix`. Same `D` schema as client. Every adapter: **set up** a per-request instance from the authenticated user, then **check** a path before the handler. Express:

```ts
import { createPermix } from 'permix/express'

const permix = createPermix<{
  post: ['create', 'read', { name: 'update'; type: Post }]
}>()

app.use(
  permix.setupMiddleware(async ({ req }) => ({
    post: {
      create: !!req.user,
      read: true,
      update: (post) => !!req.user && post?.authorId === req.user.id,
    },
  }))
) // or a Rules object, e.g. permix.template(adminRules)()

app.post('/posts', permix.checkMiddleware('post.create'), handler)
app.put(
  '/posts/:id',
  permix.checkMiddleware((c) => c('post.read') && c('post.update')),
  handler
)

// entity checks in handler, after loading the resource
permix.getOrThrow(req).check('post.update', post)
```

Denied → `403` `{ error: 'Forbidden' }` by default. Customize via `onForbidden` in `createPermix` options: Express/Node/Fastify send response yourself or throw; Hono/`permix/server` return a `Response` (`undefined`/non-`Response` → default 403). Other adapters below.

`.contextKey('name')` **returns a new, independent factory** with that key (keeps options); original keeps its own (default unique `Symbol('permix')`; tRPC/oRPC `'permix'`; TanStack Start `'__permix'`). Hooks don't carry over: call `.contextKey()` first, register hooks on the returned factory.

Hooks: register `permix.hook(...)` once on the factory. Each request's instance forwards `setup`, `ready`, `check` to it → `setup`/`ready` fire once per request; `hookOnce` fires for first request only.

## Adapter notes

- **Hono**: callback `{ c }` is `Context<any>`; type via `createPermix<D, AppEnv>()` or `setupMiddleware<AppEnv>(cb)`.
- **Elysia**: `.onBeforeHandle(permix.setupMiddleware(cb))`, route `{ beforeHandle: permix.checkMiddleware(...) }`. Inside a plugin `onBeforeHandle` is local → `{ as: 'scoped' }` to cover the parent app.
- **`permix/server`** (srvx / fetch): `middleware: [permix.setupMiddleware(cb)]`; check is `permix.checkMiddleware(...)(req, next)`.
- **Fastify** (>= 5.3, no `app.use`): `await app.register(permix.setupMiddleware(cb))`, route `{ preHandler: permix.checkMiddleware(...) }`. Rules resolve in app-wide `onRequest` by default — before route-level `onRequest` hooks and body parsing. Route-level auth (`onRequest: [app.authenticate]`, e.g. `@fastify/jwt`) or rules needing `request.body` → `setupMiddleware(cb, { hook: 'preValidation' })` (after all `onRequest`) or `{ hook: 'preHandler' }` (before route-level `preHandler` like `checkMiddleware`; register app-level `addHook('preHandler', checkMiddleware(...))` after the plugin).

### NestJS (`permix/nest`)

`permix.guard(cb)` sets up per-request instance; skips non-HTTP contexts (RPC, WebSockets, GraphQL); never denies. Enforcement = `@permix.Check(...)`; `@Check` without setup guard throws `PermixNotFoundError` (fails closed).

```ts
// module providers — global setup guard
{ provide: APP_GUARD, useValue: permix.guard(({ req }) => rulesFor(req.user)) }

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

### tRPC (`permix/trpc`) / oRPC (`permix/orpc`)

`setupContext(rules)` (rules only, no callback) returns `{ permix: instance }` to merge into procedure context; build rules from your context first.

```ts
const protectedProcedure = t.procedure.use(({ ctx, next }) =>
  next({ ctx: permix.setupContext(rulesFor(ctx.user)) })
)
export const createPost = protectedProcedure
  .use(permix.checkMiddleware('post.create'))
  .mutation(({ ctx }) => {
    /* ctx.permix.check('post.update', post) for entity checks */
  })
// oRPC: same with os.$context<...>().use(({ context, next }) => next({ context: permix.setupContext(...) }))
```

- Denials throw `TRPCError` / `ORPCError`, code `FORBIDDEN`, by default.
- `onForbidden` must **throw** or **return `next()`'s result** (let call through). Any other return incl. `undefined` → default `FORBIDDEN` error (and type error).
- `onForbidden` `path` = **permission** path (`'post.create'`; `null` for callback checks); `procedurePath` = procedure (tRPC `'posts.create'`, oRPC `['posts', 'create']`). Type `ctx`/`context` (and meta) via `createPermix<D, Context, Meta>({ onForbidden })`; else `ctx` = `Record<string, unknown>`.
- Type a custom-key factory as `TrpcPermix<D, 'name'>` / `OrpcPermix<D, 'name'>`.

### TanStack Start (`permix/tanstack-start`)

```ts
// src/start.ts
export const startInstance = createStart(() => ({
  requestMiddleware: [
    permix.setupMiddleware(async ({ request }) =>
      rulesFor(await getSession(request))
    ),
  ],
}))

export const createPost = createServerFn({ method: 'POST' })
  .middleware([permix.checkMiddleware('post.create')])
  .handler(() => {})
// entity checks inside handlers: permix.getOrThrow(context).check('post.update', post)
```

- Denial throws `PermixForbiddenError` (`status: 403`). Redirect instead: `onForbidden: () => { throw redirect({ to: '/login' }) }`; `onForbidden` returning without throwing → `PermixForbiddenError` still thrown.
- Setup callback importing server-only code (auth lib, DB client, `node:` builtins) leaks into the client bundle — Start strips only `.server()` bodies visible in app source. Use `createMiddleware().server(permix.createSetupHandler(cb))` in `src/start.ts`.
- `checkMiddleware(...)` is **function** middleware: `createServerFn().middleware([...])` or `createStart({ functionMiddleware: [...] })`, not `requestMiddleware`.
- `beforeLoad`/`loader` checks: [frontend.md](frontend.md).

### React Router (`permix/react-router`)

Server and client wiring together: [frontend.md](frontend.md).

## Next.js (`permix/next`)

Pass a rules function to `createPermix` in a server-only file. While rendering it runs once per request, first time anything checks; helper methods become async:

```ts
// lib/permix.server.ts
import { createPermix } from 'permix/next'
export const permix = createPermix<PermissionsDefinition>(async () =>
  rulesFor(await getSession())
)

// page / route handler / server action
if (!(await permix.check('post.read', post))) notFound()

// app/layout.tsx
<Providers state={await permix.dehydrate()}>

// several checks: one await, then sync
const permissions = await permix.get()
```

- `createPermix<D>()` without rules function = sync API (`setup()` + `check(): boolean`). Works only while rendering, only in the component that called `setup()`: layouts/pages render in parallel, layout doesn't re-render on client navigations → `PermixNotReadyError`. Route handlers/server actions: every call gets a new instance, so `setup()` then `check()` in same handler still throws → use rules function.
- Never call the helper inside its own rules function: rejects with `PermixError` (would wait on itself). Read session directly there.
- Route handlers/server actions: React `cache()` not request-scoped → each call sets up new instance (reruns rules function, fires `setup`/`ready` again); `await permix.get()` once for several checks.
- Register hooks at module scope next to `createPermix`.
- Client side: [frontend.md](frontend.md).

## Nuxt (`permix/nuxt`) server routes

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

## Effect, Drizzle

Optional peer deps; follow https://permix.letstri.dev/docs/integrations/effect and https://permix.letstri.dev/docs/integrations/drizzle, don't invent middleware patterns.

- **Effect**: `permix/effect` (v4; `permix/effect/v3` for Effect v3). Errors have `_tag` → `Effect.catchTag('PermixRuleNotDefinedError', …)`. Several instances → literal ids `createPermix<D, 'admin'>({ id: 'admin' })` so a missing layer is a type error.
- **Drizzle has no middleware.** `permix/drizzle` (Drizzle v1) / `permix/drizzle/legacy` (v0) generate a definition from your schema; on server pass it to a server adapter: `createPermix<DrizzleDefinition<typeof schema>>()` from e.g. `permix/hono` (optional 2nd arg narrows actions: `DrizzleDefinition<typeof schema, ['read', 'write']>`).

## Better Auth

Better Auth authenticates; Permix authorizes. No Better Auth plugin: resolve session inside adapter's `setupMiddleware` callback → per-request rules. Docs: https://permix.letstri.dev/docs/integrations/better-auth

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
createRoleRules(
  defaultAc,
  { admin: adminAc, user: userAc },
  { defaultRole: 'user' }
)
```

- `roleRules(role)` → booleans for every statement action; allowed when **any** role allows.
- Comma-separated roles (`'admin, member'`, trimmed like organization plugin) and arrays work. Unknown roles, `null`, `undefined`, roles without `statements` object → deny all, never throw. Empty values use `defaultRole` when set.
- `admin({ adminUserIds })` users bypass roles in Better Auth; `createRoleRules` doesn't know them — handle in own rules.
- Dynamic roles (`dynamicAccessControl`): `auth.api.listOrgRoles` needs caller's role to have `ac.read` and throws like `getActiveMember` → members without it lose custom roles. Instead, after the member is loaded (no member → `roleRules(null)`), read rows via `(await auth.$context).adapter.findMany({ model: 'organizationRole', where: [{ field: 'organizationId', value: activeMember.organizationId }] })` and pass `{ owner, admin, member, [row.role]: { statements: JSON.parse(row.permission) } }` to `createRoleRules`.
- Data-aware rules: spread result, override actions (`MergePermix` for the definition).
- Client: same `rulesFor(session)` from `authClient.useSession()` (or `roleRules(member?.role)` from `authClient.useActiveMember()`), `setup()` after `PermixHydrate`. Skip `setup()` while `isPending`, else denies everything until data loads.
- SPAs whose rules need server-only data: `customSession` can return `permissions: permix.dehydrate()`. Booleans only, recomputed every session fetch, stale until session refetches.
- Never `setup()` a module-level instance on server.
