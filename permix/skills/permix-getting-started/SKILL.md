---
name: permix-getting-started
description: >-
  Sets up Permix in an application: install, createPermix schema, setup rules, templates for roles, createRules. Use when adding Permix, defining permission types, role-based access, or permix.setup in a user project.
metadata:
  type: core
  library: permix
  library_version: '4.6.0'
requires: []
sources:
  - 'letstri/permix:docs/content/docs/guide/architecture.mdx'
  - 'letstri/permix:docs/content/docs/quick-start.mdx'
  - 'letstri/permix:docs/content/docs/guide/setup.mdx'
  - 'letstri/permix:docs/content/docs/guide/template.mdx'
  - 'letstri/permix:docs/content/docs/guide/instance.mdx'
  - 'letstri/permix:docs/content/docs/guide/events.mdx'
  - 'letstri/permix:docs/content/docs/migration-v3-to-v4.mdx'
  - 'letstri/permix:permix/src/core/index.ts'
---

# Permix — getting started

Docs: https://permix.letstri.dev/docs/quick-start

Permix v4 uses action tuples (`post: ['read', { name: 'edit'; type: Post }]`), not v3 `{ action, dataType }` — https://permix.letstri.dev/docs/migration-v3-to-v4

## 1. Define the permission schema (once)

Shared module (e.g. `lib/permix.ts`). Generic `D` of `createPermix<D>()` = source of truth for all paths/rules. Shapes:

```ts
import { createPermix } from 'permix'

// nested resources (most common)
export const permix = createPermix<{
  post: ['create', 'read', 'update', 'delete']
  comment: ['create', 'read']
}>()

// flat list (single resource)
createPermix<['read', 'write']>()

// deep tree (orgs, workspaces)
createPermix<{
  workspace: {
    billing: ['view', 'update']
    member: ['invite', 'remove']
  }
}>()
```

## 2. Assign rules with `setup`

```ts
permix.setup({
  post: { create: true, read: true, update: false, delete: false },
  comment: { create: true, read: true },
})
```

- Every action in `D` must appear in every `setup()` call (`false` to deny).
- Leaf: `boolean`, or `(data) => boolean` when it depends on the resource at check time (**permix** skill, `references/check.md`).
- `check()` before `setup()`/`hydrate()` throws `PermixNotReadyError`.
- `setup` **replaces** previous rules. Call after login, on route change, or when active user/tenant changes.
- Rules known upfront → `createPermix<D>(rules)`: ready immediately, no separate `setup`.
- Typed rules in another file: `createRules<D>({...})` from `permix`, then `permix.setup(rules)`.

## 3. Role presets — `template`

```ts
const admin = permix.template({
  post: { create: true, read: true, update: true, delete: true },
})
permix.setup(admin()) // after resolving user's role

// parameterized
const forUser = permix.template((user: User) => ({
  post: { update: (post) => post.authorId === user.id },
}))
permix.setup(forUser(currentUser))
```

Events (`hook`, `hookOnce`): https://permix.letstri.dev/docs/guide/events

Next: the **permix** skill — checks, UI gating, server enforcement.
