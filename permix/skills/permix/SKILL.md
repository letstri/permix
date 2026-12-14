---
name: permix
description: >-
  Applies Permix authorization once a schema exists: permix.check() paths and ReBAC callbacks, frontend bindings (permix/react, permix/vue, permix/solid, permix/svelte) with SSR dehydrate/hydrate for Next.js, TanStack Start and React Router, the permix/nuxt module, server middleware (permix/express, hono, fastify, nest, trpc, orpc, node, elysia), and Better Auth sessions and access control roles (permix/better-auth). Use for anything past initial setup — checking permissions, gating UI, or protecting routes. For creating the schema and first `permix.setup()`, use permix-getting-started first.
metadata:
  type: core
  library: permix
  library_version: '4.6.0'
requires:
  - permix-getting-started
sources:
  - 'letstri/permix:docs/content/docs/guide/architecture.mdx'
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

Assumes a `permix` instance exists (see **permix-getting-started**). Load only the matching reference:

- [references/check.md](references/check.md) — `check()` paths, callbacks, `~all`/`~any`, ReBAC with entity data, `isReady`
- [references/frontend.md](references/frontend.md) — React/Vue/Nuxt/Solid/Svelte bindings; SSR `dehydrate`/`hydrate` incl. Next.js, TanStack Start, React Router
- [references/server.md](references/server.md) — server adapters (middleware, Nest guard, tRPC/oRPC context, Next.js, Nuxt server routes), Effect, Drizzle, Better Auth

Docs: https://permix.letstri.dev/docs — examples: https://github.com/letstri/permix/tree/main/examples

## Rules that apply everywhere

- **Authorize on the server.** Client `check` (React/Vue/Nuxt/Solid/Svelte) = UX only. Mirror every path server-side: `checkMiddleware` (Nest `@Check`, React Router `checkOrThrow`); Nuxt: `definePageMeta({ permix })` + `requirePermission(event, ...)` in server routes. Build rules from the authenticated session, never client-supplied data; auth must run before Permix setup.
- **Same schema + path strings** (`post.update`, no ad-hoc strings) in client hooks and server middleware, else types/behavior drift.
- **One rules function.** Shared module exports definition type + pure `rulesFor(session)` (no fetching, no server-only imports); server adapter and client `setup` both call it. Layout: https://permix.letstri.dev/docs/guide/architecture
- **`check` before `setup`/`hydrate` throws `PermixNotReadyError`** (core, React, Vue, Solid, Svelte, `<Check>`). Gate UI on `isReady`/`isReadyAsync`; on server, set up per-request instance before checking. Exception: Nuxt `usePermix().check` / `<PermixCheck>` never throw — `false` until loaded (also after failed load: see `usePermix().error`).
- **SSR `hydrate` alone insufficient.** Restores booleans only and doesn't mark ready; call `setup` again on client for function/ReBAC rules — SSR section of [references/frontend.md](references/frontend.md).
