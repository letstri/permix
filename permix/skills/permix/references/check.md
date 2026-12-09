# Permix — checking permissions

Docs: https://permix.letstri.dev/docs/guide/check

## Dot-path (single action)

```ts
permix.check('post.create')
permix.check('workspace.billing.view')
```

## Callback (multiple conditions)

Each `c('path')` evaluates immediately to a boolean (not lazy):

```ts
permix.check((c) => c('post.read') && c('post.update'))
permix.check((c) => c('post.delete') || c('admin.override'))
permix.check((c) => !c('post.read'))
```

## Aggregate tokens

`'~any'` = at least one rule in scope truthy; `'~all'` = every rule in scope truthy.

```ts
permix.check('~any') // whole tree
permix.check('post.~all') // all post.* rules
permix.check('workspace.~any')
```

Aggregation calls function rules without data; entity-only rules may count as `false`.

## Entity-aware actions (ReBAC / ABAC)

Give actions a `type` to receive the resource at check time:

```ts
interface Post {
  id: string
  authorId: string
}

const permix = createPermix<{
  post: [
    'read',
    { name: 'update'; type: Post },
    { name: 'delete'; type: Post; required: true },
  ]
}>()

const currentUser = { id: userId }

permix.setup({
  post: {
    read: true,
    update: (post) => post?.authorId === currentUser.id,
    delete: (post) => post.authorId === currentUser.id,
  },
})

permix.check('post.update', post) // data optional
permix.check('post.delete', post) // required: true → data required
```

**ReBAC**: capture **actor** in closures at `setup`; pass **resource** at `check`. No separate ReBAC API.

## Readiness

```ts
permix.isReady() // sync
await permix.isReadyAsync() // resolves once setup (or initial rules) done
```

Use when permissions load async (fetch user → `setup`).

## Common mistakes

| Mistake | Fix |
| --- | --- |
| Checking before `setup` | `setup` after auth; gate UI on `isReady` |
| Path not in schema | Add action to `createPermix<D>()` generic |
| Missing check data | Add `type` / `required: true` on action; pass entity to `check` |
| Trusting client-only checks | Enforce same paths on server (`references/server.md`), same schema + path strings |
| Expecting lazy `c()` | Combine with `&&` / `\|\|`; each `c()` runs immediately |
