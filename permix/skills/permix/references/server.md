# Permix — server middleware

Authorization must run on the server. Client checks are UX only.

Docs: https://permix.letstri.dev/docs/integrations/express

## Pattern (Express-style; similar for Hono, Fastify, Node, Nest)

Import from the framework subpath, not bare `permix`:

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

### Attach rules per request

```ts
app.use(
  permix.setupMiddleware(async ({ req }) => {
    const user = req.user
    return {
      post: {
        create: true,
        read: true,
        update: (post) => post.authorId === user.id,
      },
    }
  })
)
```

`setupMiddleware` accepts either a `Rules<D>` object or `({ req, res, next }) => Rules<D>` (sync or async).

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

Denied requests default to `403` with `{ error: 'Forbidden' }`. Customize with `onForbidden` in `createPermix` options.

### NestJS (`permix/nest`)

Use a global `APP_GUARD` plus `@Check`. The guard always sets up the per-request instance and only enforces a path when the decorator is present:

```ts
import { APP_GUARD } from '@nestjs/core'
import { createPermix } from 'permix/nest'

const permix = createPermix<{
  post: ['create', 'read']
}>()

{
  provide: APP_GUARD,
  useValue: permix.guard(({ req }) => ({
    post: { create: !!req.user, read: true },
  })),
}

@Get()
@permix.Check('post.read')
findAll() {}
```

Entity checks run in the handler after the resource is loaded: `permix.getOrThrow(req).check('post.update', post)`.

### Access instance in handlers

```ts
app.get('/posts/:id', (req, res) => {
  const p = permix.getOrThrow(req)
  if (p.check('post.read', post)) {
    /* ... */
  }
})
```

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
| Generic HTTP | `permix/node` or `permix/server` |
| React Router (v8) | `permix/react-router` — `setupMiddleware` / `checkMiddleware` in route `middleware`, `checkOrThrow({ request, context }, ...)` in loaders/actions |
| Elysia | `permix/elysia` |
| Effect | `permix/effect` (v4; `permix/effect/v3` for Effect v3) — see integration docs |
| Drizzle ORM | `permix/drizzle` (and `permix/drizzle/legacy`) — see integration docs |
| Better Auth roles | `permix/better-auth` (`createRoleRules`) — not middleware; use with any adapter above |

Use the same `D` schema shape as the client instance.

Effect and Drizzle are optional peer dependencies; follow https://permix.letstri.dev/docs/integrations/effect and https://permix.letstri.dev/docs/integrations/drizzle rather than inventing middleware patterns.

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
- `listOrgRoles` (dynamic roles) throws like `getActiveMember`: load the member first and return `roleRules(null)` when there is none.
- Spread the result and override actions to add data-aware rules (`MergePermix` for the definition).
- On the client, run the same `rulesFor(session)` from `authClient.useSession()` (or `roleRules(member?.role)` from `authClient.useActiveMember()`) and `setup()` after `PermixHydrate`. Skip `setup()` while `isPending`, or it denies everything until the data loads.
- For SPAs whose rules need server-only data, `customSession` can return `permissions: permix.dehydrate()`. Booleans only, recomputed on every session fetch, and stale until the session refetches.
- Never `setup()` a module-level instance on the server.

Docs: https://permix.letstri.dev/docs/integrations/better-auth

## tRPC / oRPC

Use the adapter’s procedure/middleware helpers so checks run before the handler body. See integration docs for middleware names.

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
- In route handlers and server actions React `cache()` isn't request-scoped, so each call sets up a new instance (reruns the rules function, fires `setup`/`ready` again); `await permix.get()` once for several checks.
- Keep `lib/permix.ts` (definition types) free of server imports so client components can import its types.

## Templates on the server

```ts
const rules = permix.template(adminRules)()
app.use(permix.setupMiddleware(rules))
```

## Checklist

- [ ] `setupMiddleware` runs **before** `checkMiddleware` on protected routes (Nest: register `permix.guard(...)` as `APP_GUARD` before `@Check`)
- [ ] Rules derived from authenticated `req.user` (or RPC context), not client headers alone
- [ ] Entity checks pass resource data when the action has `type` / `required: true`
- [ ] Same paths as frontend (`post.update`, not ad-hoc strings)
