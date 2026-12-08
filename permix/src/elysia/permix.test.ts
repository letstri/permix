import { Elysia } from 'elysia'
import { describe, expect, expectTypeOf, it } from 'vitest'

import type { ValidateDefinition } from '../core'
import { PermixNotFoundError } from '../core'
import { createPermix } from './permix'

interface Post {
  id: string
  authorId: string
}

type PermissionsDefinition = ValidateDefinition<{
  post: ['create', 'read', 'update']
  user: ['delete']
}>

type PostWithData = ValidateDefinition<{
  post: [{ name: 'create'; type: Post }]
}>

describe(createPermix, () => {
  const permix = createPermix<PermissionsDefinition>()

  it('should throw ts error', () => {
    // @ts-expect-error path does not exist
    permix.checkMiddleware('post.delete')
  })

  it('should allow access when permission is granted', async () => {
    const app = new Elysia()
      .onBeforeHandle(
        permix.setupMiddleware({
          post: { create: true, read: false, update: false },
          user: { delete: false },
        })
      )
      .post('/posts', () => ({ success: true }), {
        beforeHandle: permix.checkMiddleware('post.create'),
      })

    const res = await app.handle(
      new Request('http://localhost/posts', { method: 'POST' })
    )
    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toStrictEqual({ success: true })
  })

  it('should deny access when permission is not granted', async () => {
    const app = new Elysia()
      .onBeforeHandle(
        permix.setupMiddleware(() => ({
          post: { create: false, read: false, update: false },
          user: { delete: false },
        }))
      )
      .post('/posts', () => ({ success: true }), {
        beforeHandle: permix.checkMiddleware('post.create'),
      })

    const res = await app.handle(
      new Request('http://localhost/posts', { method: 'POST' })
    )
    expect(res.status).toBe(403)
    await expect(res.json()).resolves.toStrictEqual({ error: 'Forbidden' })
  })

  it('should work with custom error handler', async () => {
    const permix = createPermix<PermissionsDefinition>({
      onForbidden: ({ context }) => {
        context.set.status = 403
        return { error: 'Custom error' }
      },
    })

    const app = new Elysia()
      .onBeforeHandle(
        permix.setupMiddleware(() => ({
          post: { create: false, read: false, update: false },
          user: { delete: false },
        }))
      )
      .post('/posts', () => ({ success: true }), {
        beforeHandle: permix.checkMiddleware('post.create'),
      })

    const res = await app.handle(
      new Request('http://localhost/posts', { method: 'POST' })
    )
    expect(res.status).toBe(403)
    await expect(res.json()).resolves.toStrictEqual({ error: 'Custom error' })
  })

  it('should work with custom error and params', async () => {
    const permix = createPermix<PermissionsDefinition>({
      onForbidden: ({ context, path }) => {
        context.set.status = 403
        return { error: `You do not have permission for ${path}` }
      },
    })

    const app = new Elysia()
      .onBeforeHandle(
        permix.setupMiddleware(() => ({
          post: { create: false, read: false, update: false },
          user: { delete: false },
        }))
      )
      .post('/posts', () => ({ success: true }), {
        beforeHandle: permix.checkMiddleware('post.create'),
      })

    const res = await app.handle(
      new Request('http://localhost/posts', { method: 'POST' })
    )
    expect(res.status).toBe(403)
    await expect(res.json()).resolves.toStrictEqual({
      error: 'You do not have permission for post.create',
    })
  })

  it('should pass data through to a rule callback', async () => {
    const permix = createPermix<PostWithData>()

    const app = new Elysia()
      .onBeforeHandle(
        permix.setupMiddleware({
          post: { create: (post) => post?.authorId === '1' },
        })
      )
      .post('/posts', () => ({ success: true }), {
        beforeHandle: permix.checkMiddleware('post.create', {
          id: 'a',
          authorId: '1',
        }),
      })

    const res = await app.handle(
      new Request('http://localhost/posts', { method: 'POST' })
    )
    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toStrictEqual({ success: true })
  })

  it('should work with checker callback form', async () => {
    const app = new Elysia()
      .onBeforeHandle(
        permix.setupMiddleware({
          post: { create: true, read: true, update: false },
          user: { delete: true },
        })
      )
      .post('/posts', () => ({ success: true }), {
        beforeHandle: permix.checkMiddleware(
          (c) => c('post.create') && c('user.delete')
        ),
      })

    const res = await app.handle(
      new Request('http://localhost/posts', { method: 'POST' })
    )
    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toStrictEqual({ success: true })
  })

  it('should work with template', async () => {
    const template = permix.template({
      post: { create: true, read: true, update: true },
      user: { delete: true },
    })

    const app = new Elysia()
      .onBeforeHandle(permix.setupMiddleware(() => template()))
      .post('/posts', () => ({ success: true }), {
        beforeHandle: permix.checkMiddleware('post.create'),
      })

    const res = await app.handle(
      new Request('http://localhost/posts', { method: 'POST' })
    )
    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toStrictEqual({ success: true })
  })

  it('should dehydrate permissions', async () => {
    const template = permix.template({
      post: { create: true, read: false, update: true },
      user: { delete: false },
    })

    const app = new Elysia()
      .onBeforeHandle(permix.setupMiddleware(() => template()))
      .get('/dehydrate', (context) => permix.getOrThrow(context).dehydrate())

    const res = await app.handle(new Request('http://localhost/dehydrate'))
    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toStrictEqual({
      post: { create: true, read: false, update: true },
      user: { delete: false },
    })
  })

  it('should let two factories with different keys coexist on the same context', async () => {
    const admin = createPermix<PermissionsDefinition>().contextKey('admin')
    const guest = createPermix<PermissionsDefinition>().contextKey('guest')

    const app = new Elysia()
      .onBeforeHandle(
        admin.setupMiddleware(() => ({
          post: { create: true, read: true, update: true },
          user: { delete: true },
        }))
      )
      .onBeforeHandle(
        guest.setupMiddleware(() => ({
          post: { create: false, read: true, update: false },
          user: { delete: false },
        }))
      )
      .post('/admin', () => ({ scope: 'admin' }), {
        beforeHandle: admin.checkMiddleware('post.create'),
      })
      .post('/guest', () => ({ scope: 'guest' }), {
        beforeHandle: guest.checkMiddleware('post.create'),
      })

    const adminResponse = await app.handle(
      new Request('http://localhost/admin', { method: 'POST' })
    )
    expect(adminResponse.status).toBe(200)
    await expect(adminResponse.json()).resolves.toStrictEqual({
      scope: 'admin',
    })

    const guestResponse = await app.handle(
      new Request('http://localhost/guest', { method: 'POST' })
    )
    expect(guestResponse.status).toBe(403)
    await expect(guestResponse.json()).resolves.toStrictEqual({
      error: 'Forbidden',
    })
  })
})

describe('get / getOrThrow', () => {
  const permix = createPermix<PermissionsDefinition>()

  it('should return null when setupMiddleware has not run', async () => {
    const app = new Elysia().get('/', (context) => ({
      result: permix.get(context),
    }))

    const res = await app.handle(new Request('http://localhost/'))
    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toStrictEqual({ result: null })
  })

  it('should return the instance when setupMiddleware has run', async () => {
    const app = new Elysia()
      .onBeforeHandle(
        permix.setupMiddleware({
          post: { create: true, read: true, update: true },
          user: { delete: true },
        })
      )
      .get('/', (context) => ({
        hasCheck: typeof permix.getOrThrow(context).check === 'function',
      }))

    const res = await app.handle(new Request('http://localhost/'))
    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toStrictEqual({ hasCheck: true })
  })

  it('getOrThrow should throw PermixNotFoundError when missing', async () => {
    const app = new Elysia()
      .onError(({ error, set }) => {
        if (error instanceof PermixNotFoundError) {
          set.status = 500
          return { error: error.message, name: error.name }
        }
        set.status = 500
        return { error: 'unknown' }
      })
      .get('/', (context) => permix.getOrThrow(context))

    const res = await app.handle(new Request('http://localhost/'))
    expect(res.status).toBe(500)
    await expect(res.json()).resolves.toStrictEqual({
      error:
        '[Permix]: Instance not found. Please setup the permix instance first.',
      name: 'PermixNotFoundError',
    })
  })
})

describe('request isolation', () => {
  it('should not expose an instance from a previous request', async () => {
    const permix = createPermix<PermissionsDefinition>()
    const rules = {
      post: { create: true, read: true, update: true },
      user: { delete: true },
    }
    const app = new Elysia()
      .get('/setup', () => 'ok', {
        beforeHandle: permix.setupMiddleware(rules),
      })
      .get('/nosetup', (context) => ({ found: permix.get(context) !== null }))

    await app.handle(new Request('http://localhost/setup'))
    const res = await app.handle(new Request('http://localhost/nosetup'))

    await expect(res.json()).resolves.toStrictEqual({ found: false })
  })

  it('should keep concurrent requests isolated', async () => {
    const permix = createPermix<PermissionsDefinition>()
    const app = new Elysia()
      .onBeforeHandle(
        permix.setupMiddleware(({ context }) => {
          const admin = context.request.headers.get('x-role') === 'admin'
          return {
            post: { create: admin, read: true, update: admin },
            user: { delete: admin },
          }
        })
      )
      .onBeforeHandle(async () => {
        await new Promise((resolve) => setTimeout(resolve, 5))
      })
      .delete('/users', () => 'deleted', {
        beforeHandle: permix.checkMiddleware('user.delete'),
      })

    const [admin, guest] = await Promise.all(
      ['admin', 'guest'].map((role) =>
        app.handle(
          new Request('http://localhost/users', {
            method: 'DELETE',
            headers: { 'x-role': role },
          })
        )
      )
    )

    expect(admin?.status).toBe(200)
    expect(guest?.status).toBe(403)
  })
})

describe('checkMiddleware without setupMiddleware', () => {
  it('should throw PermixNotFoundError and reach Elysia error handler', async () => {
    const permix = createPermix<PermissionsDefinition>()

    const app = new Elysia()
      .onError(({ error, set }) => {
        if (error instanceof PermixNotFoundError) {
          set.status = 500
          return { error: error.message }
        }
        set.status = 500
        return { error: 'unknown' }
      })
      .post('/posts', () => ({ success: true }), {
        beforeHandle: permix.checkMiddleware('post.create'),
      })

    const res = await app.handle(
      new Request('http://localhost/posts', { method: 'POST' })
    )
    expect(res.status).toBe(500)
    await expect(res.json()).resolves.toStrictEqual({
      error:
        '[Permix]: Instance not found. Please setup the permix instance first.',
    })
  })
})

describe('key exposure', () => {
  it('should expose the key on the factory return', () => {
    const permix =
      createPermix<PermissionsDefinition>().contextKey('custom-key')
    expect(permix.key).toBe('custom-key')
  })

  it('should expose a symbol key when using default', () => {
    const permix = createPermix<PermissionsDefinition>()
    expect(permix.key).toBeTypeOf('symbol')
  })

  it('should fail closed when a custom onForbidden returns nothing', async () => {
    const permix = createPermix<PermissionsDefinition>({
      onForbidden: () => undefined,
    })

    const app = new Elysia()
      .onBeforeHandle(
        permix.setupMiddleware(() => ({
          post: { create: false, read: false, update: false },
          user: { delete: false },
        }))
      )
      .get('/posts', () => ({ secret: true }), {
        beforeHandle: permix.checkMiddleware('post.read'),
      })

    const response = await app.handle(new Request('http://localhost/posts'))

    expect(response.status).toBe(403)
    await expect(response.json()).resolves.toStrictEqual({ error: 'Forbidden' })
  })
})

describe('contextKey', () => {
  it('should return a new independent factory', () => {
    const base = createPermix<PermissionsDefinition>()
    const a = base.contextKey('a')
    const b = base.contextKey('b')

    expect(a).not.toBe(b)
    expect(a).not.toBe(base)
    expect(a.key).toBe('a')
    expect(b.key).toBe('b')
    expect(base.key).toBeTypeOf('symbol')
  })
})

describe('scoped and global hooks', () => {
  const rules = {
    post: { create: false, read: true, update: false },
    user: { delete: false },
  }

  it('should type-check as local, scoped and global hooks', () => {
    const permix = createPermix<PermissionsDefinition>()

    new Elysia()
      .state('count', 0)
      .derive(() => ({ requestId: '1' }))
      .onBeforeHandle(permix.setupMiddleware(rules))
      .onBeforeHandle({ as: 'local' }, permix.setupMiddleware(rules))
      .onBeforeHandle(
        { as: 'scoped' },
        permix.setupMiddleware(({ context }) => {
          expectTypeOf(context.request).toEqualTypeOf<Request>()
          expectTypeOf(context.params).toEqualTypeOf<
            Record<string, string | undefined>
          >()
          return rules
        })
      )
      .onBeforeHandle({ as: 'global' }, permix.setupMiddleware(rules))
      .onBeforeHandle({ as: 'scoped' }, permix.checkMiddleware('post.read'))
      .onBeforeHandle({ as: 'global' }, permix.checkMiddleware('post.read'))
      .get('/posts/:id', () => ({ ok: true }), {
        beforeHandle: [
          permix.setupMiddleware(rules),
          permix.checkMiddleware('post.read'),
        ],
      })
  })

  it('should share a scoped setup hook from a plugin with the parent app', async () => {
    const permix = createPermix<PermissionsDefinition>()

    const permixPlugin = new Elysia({ name: 'permix' }).onBeforeHandle(
      { as: 'scoped' },
      permix.setupMiddleware(({ context }) => ({
        post: {
          create: context.request.headers.get('x-role') === 'admin',
          read: true,
          update: false,
        },
        user: { delete: false },
      }))
    )

    const app = new Elysia()
      .use(permixPlugin)
      .get('/posts', () => ({ ok: true }), {
        beforeHandle: permix.checkMiddleware('post.read'),
      })
      .post('/posts', () => ({ created: true }), {
        beforeHandle: permix.checkMiddleware('post.create'),
      })

    const read = await app.handle(new Request('http://localhost/posts'))
    expect(read.status).toBe(200)
    await expect(read.json()).resolves.toStrictEqual({ ok: true })

    const denied = await app.handle(
      new Request('http://localhost/posts', { method: 'POST' })
    )
    expect(denied.status).toBe(403)

    const created = await app.handle(
      new Request('http://localhost/posts', {
        method: 'POST',
        headers: { 'x-role': 'admin' },
      })
    )
    expect(created.status).toBe(200)
    await expect(created.json()).resolves.toStrictEqual({ created: true })
  })

  it('should not reach the parent app with a local (default) plugin hook', async () => {
    const permix = createPermix<PermissionsDefinition>()

    const app = new Elysia()
      .onError(({ error, set }) => {
        set.status = 500
        return { notFound: error instanceof PermixNotFoundError }
      })
      .use(new Elysia().onBeforeHandle(permix.setupMiddleware(rules)))
      .get('/posts', () => ({ ok: true }), {
        beforeHandle: permix.checkMiddleware('post.read'),
      })

    const res = await app.handle(new Request('http://localhost/posts'))
    expect(res.status).toBe(500)
    await expect(res.json()).resolves.toStrictEqual({ notFound: true })
  })
})
