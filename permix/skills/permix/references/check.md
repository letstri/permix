# Permix — checking permissions

Docs: https://permix.letstri.dev/docs/guide/check

```ts
permix.check('post.create')
permix.check('workspace.billing.view')
permix.check((c) => c('post.read') && c('post.update')) // each c() runs immediately (not lazy)
```

Path missing from the current rules (e.g. rules built at runtime, or `{ post: true }` checked as `post.create`) throws `PermixRuleNotDefinedError`, not `false`.

## Aggregate tokens

`'~any'` = at least one rule in scope truthy; `'~all'` = every rule in scope truthy.

```ts
permix.check('~any') // whole tree
permix.check('post.~all') // all post.* rules
```

Aggregation calls function rules without data; entity-only rules may count as `false`.

## Entity-aware actions (ReBAC / ABAC)

Give actions a `type` to receive the resource at check time:

```ts
const permix = createPermix<{
  post: [
    'read',
    { name: 'update'; type: Post },
    { name: 'delete'; type: Post; required: true },
  ]
}>()

permix.setup({
  post: {
    read: true,
    update: (post) => post?.authorId === currentUser.id, // data optional → may be undefined
    delete: (post) => post.authorId === currentUser.id,
  },
})

permix.check('post.update', post) // data optional
permix.check('post.delete', post) // required: true → data required
```

**ReBAC**: capture **actor** in closures at `setup`; pass **resource** at `check`. No separate ReBAC API.

## Readiness

`permix.isReady()` (sync), `await permix.isReadyAsync()` (resolves once setup or initial rules done) — for async loading (fetch user → `setup`).
