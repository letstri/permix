---
name: permix-getting-started
description: >-
  Sets up Permix in an application: install, createPermix schema, setup rules, templates for roles, createRules. Use when adding Permix, defining permission types, role-based access, or permix.setup in a user project.
metadata:
  type: core
  library: permix
  library_version: '4.5.0'
requires: []
sources:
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

From v3? Use action tuples, not `{ action, dataType }` — https://permix.letstri.dev/docs/migration-v3-to-v4

## Install

```bash
pnpm add permix # or npm / yarn
```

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

Every action in `D` must appear in every `setup()` call (`false` to deny).

## 2. Assign rules with `setup`

```ts
permix.setup({
  post: { create: true, read: true, update: false, delete: false },
  comment: { create: true, read: true },
})
```

- Leaf: `boolean`, or `(data) => boolean` when it depends on the resource at check time (**permix** skill, `references/check.md`).
- `setup` **replaces** previous rules. Call after login, on route change, or when active user/tenant changes.

## 3. Optional: initial rules at construction

Rules known upfront → no separate bootstrap:

```ts
export const permix = createPermix<{ post: ['read'] }>({
  post: { read: true },
})

permix.isReady() // true immediately
```

## 4. Reusable role presets — `template`

```ts
const admin = permix.template({
  post: { create: true, read: true, update: true, delete: true },
})
const member = permix.template({
  post: { create: false, read: true, update: true, delete: false },
})

permix.setup(admin()) // after resolving user's role

// parameterized
const forUser = permix.template((user: User) => ({
  post: { update: (post) => post.authorId === user.id },
}))
permix.setup(forUser(currentUser))
```

## 5. Typed rules factory — `createRules`

Type-safe rules in another file:

```ts
import { createPermix, createRules } from 'permix'

const rules = createRules<{ post: ['create'] }>({
  post: { create: true },
})

permix.setup(rules)
```

## 6. First check

```ts
permix.check('post.read') // boolean
```

Before `setup` → throws `PermixNotReadyError`. Unknown path → `PermixRuleNotDefinedError`.

## 7. React to permission changes (optional)

```ts
permix.hook('setup', () => {}) // every rules change (e.g. refresh UI cache)
permix.hookOnce('ready', () => {}) // first successful setup only
```

Docs: https://permix.letstri.dev/docs/guide/events

## Checklist for new apps

- [ ] One exported `permix` instance (same reference everywhere)
- [ ] Schema covers every permission the app uses
- [ ] `setup` runs once auth/session known
- [ ] UI waits for `isReady` or handles not-ready (**permix** skill, `references/frontend.md`)
- [ ] Server routes use middleware (**permix** skill, `references/server.md`) — never client checks alone
