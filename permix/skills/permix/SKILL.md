---
name: permix
description: >-
  Applies Permix authorization once a schema exists: permix.check() paths and ReBAC callbacks, frontend bindings (permix/react, permix/vue, permix/solid, permix/svelte) with SSR dehydrate/hydrate for Next.js, TanStack Start and React Router, the permix/nuxt module, server middleware (permix/express, hono, fastify, nest, trpc, orpc, node, elysia), and Better Auth sessions and access control roles (permix/better-auth). Use for anything past initial setup — checking permissions, gating UI, or protecting routes. For creating the schema and first `permix.setup()`, use permix-getting-started first.
metadata:
  type: core
  library: permix
  library_version: '4.5.0'
requires:
  - permix-getting-started
sources:
  - 'letstri/permix:docs/content/docs/guide/check.mdx'
  - 'letstri/permix:docs/content/docs/guide/rebac.mdx'
  - 'letstri/permix:docs/content/docs/guide/ready.mdx'
  - 'letstri/permix:docs/content/docs/guide/hydration.mdx'
  - 'letstri/permix:docs/content/docs/integrations/react.mdx'
  - 'letstri/permix:docs/content/docs/integrations/vue.mdx'
  - 'letstri/permix:docs/content/docs/integrations/nuxt.mdx'
  - 'letstri/permix:docs/content/docs/integrations/solid.mdx'
  - 'letstri/permix:docs/content/docs/integrations/svelte.mdx'
  - 'letstri/permix:docs/content/docs/integrations/next.mdx'
  - 'letstri/permix:docs/content/docs/integrations/tanstack-start.mdx'
  - 'letstri/permix:docs/content/docs/integrations/react-router.mdx'
  - 'letstri/permix:docs/content/docs/integrations/express.mdx'
  - 'letstri/permix:docs/content/docs/integrations/hono.mdx'
  - 'letstri/permix:docs/content/docs/integrations/fastify.mdx'
  - 'letstri/permix:docs/content/docs/integrations/nest.mdx'
  - 'letstri/permix:docs/content/docs/integrations/trpc.mdx'
  - 'letstri/permix:docs/content/docs/integrations/orpc.mdx'
  - 'letstri/permix:docs/content/docs/integrations/node.mdx'
  - 'letstri/permix:docs/content/docs/integrations/server.mdx'
  - 'letstri/permix:docs/content/docs/integrations/elysia.mdx'
  - 'letstri/permix:docs/content/docs/integrations/better-auth.mdx'
  - 'letstri/permix:docs/content/docs/integrations/drizzle.mdx'
  - 'letstri/permix:permix/src/core/check.ts'
---

# Permix — check, frontend, server

Assumes a `permix` instance already exists (see **permix-getting-started**). Load the reference file that matches the task instead of reading everything:

| Task | Reference |
| --- | --- |
| `permix.check()` paths, callbacks, `~all`/`~any`, ReBAC/ABAC with entity data, `isReady` | [references/check.md](references/check.md) |
| React, Vue, Nuxt, Solid, or Svelte UI — `permix/nuxt` module, `PermixProvider`, `usePermix`, `createComponents`, SSR `dehydrate`/`hydrate` for Next.js / TanStack Start / React Router | [references/frontend.md](references/frontend.md) |
| Protecting Express, Hono, Fastify, NestJS, tRPC, oRPC, Node, `permix/server`, Elysia, TanStack Start server functions, Next.js, or Nuxt server routes — `setupMiddleware`/`setupContext`, `checkMiddleware`, Nest `guard` / `@Check`, Nuxt `requirePermission`; Drizzle definitions; Better Auth sessions and roles (`permix/better-auth`) | [references/server.md](references/server.md) |

## Rules that apply everywhere

- **Authorization must run on the server.** Client-side `check` (React/Vue/Nuxt/Solid/Svelte) is UX only — mirror every path on the server: `checkMiddleware` (Nest `@Check`, React Router `checkOrThrow`), or in Nuxt `definePageMeta({ permix })` page rules plus `requirePermission(event, ...)` in server routes. See [references/server.md](references/server.md).
- **Use the same schema and path strings** (`post.update`, not ad-hoc strings) across client hooks and server middleware, or types and behavior drift apart.
- **`check` before `setup`/`hydrate`** throws `PermixNotReadyError` (core, React, Vue, Solid, Svelte, `<Check>`) — gate UI with `isReady`/`isReadyAsync`, and set up the per-request instance before checking on the server. Exception: Nuxt's `usePermix().check` and `<PermixCheck>` never throw — they return `false` until permissions load (and after a failed load: check `usePermix().error`).
- **SSR `hydrate` alone is not enough.** It only restores booleans; call `setup` again on the client for function-based/ReBAC rules — see the SSR section of [references/frontend.md](references/frontend.md).
