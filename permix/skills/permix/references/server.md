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

Register `permix.hook(...)` once on the factory. Each request's instance forwards `setup`, `ready` and `check` to it, so `setup`/`ready` fire once per request; `hookOnce` fires for the first request only. Same for `permix/next` hooks registered at module scope.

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
| Elysia | `permix/elysia` |
| Effect | `permix/effect` (v4; `permix/effect/v3` for Effect v3) — see integration docs |
| Drizzle ORM | `permix/drizzle` (and `permix/drizzle/legacy`) — see integration docs |

Use the same `D` schema shape as the client instance.

Effect and Drizzle are optional peer dependencies; follow https://permix.letstri.dev/docs/integrations/effect and https://permix.letstri.dev/docs/integrations/drizzle rather than inventing middleware patterns.

## tRPC / oRPC

Use the adapter’s procedure/middleware helpers so checks run before the handler body. See integration docs for middleware names.

## Next.js (`permix/next`)

Pass a rules function to `createPermix` in a server-only file. It runs once per request, the first time anything checks, and the helper's methods become async:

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

- `createPermix<D>()` without a rules function keeps the sync API (`setup()` + `check(): boolean`). Then only check in the component that called `setup()`: layouts and pages render in parallel, the layout doesn't re-render on client navigations, and route handlers never render it → `PermixNotReadyError`.
- In route handlers and server actions React `cache()` isn't request-scoped, so each call reruns the rules function; `await permix.get()` once for several checks.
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
