import { Hono } from 'hono'
import type { MiddlewareHandler } from 'hono'
import { createMiddleware } from 'hono/factory'
import { describe, expect, expectTypeOf, it } from 'vitest'

import type { ValidateDefinition } from '../core'
import { PermixNotFoundError } from '../core'
import type { HonoPermix } from './permix'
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
    const app = new Hono()

    app.use(
      permix.setupMiddleware({
        post: { create: true, read: false, update: false },
        user: { delete: false },
      })
    )

    app.post('/posts', permix.checkMiddleware('post.create'), (c) =>
      c.json({ success: true })
    )

    const res = await app.request('/posts', { method: 'POST' })
    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toStrictEqual({ success: true })
  })

  it('should deny access when permission is not granted', async () => {
    const app = new Hono()

    app.use(
      '*',
      permix.setupMiddleware(() => ({
        post: { create: false, read: false, update: false },
        user: { delete: false },
      }))
    )

    app.post('/posts', permix.checkMiddleware('post.create'), (c) =>
      c.json({ success: true })
    )

    const res = await app.request('/posts', { method: 'POST' })
    expect(res.status).toBe(403)
    await expect(res.json()).resolves.toStrictEqual({ error: 'Forbidden' })
  })

  it('should work with custom error handler', async () => {
    const permix = createPermix<PermissionsDefinition>({
      onForbidden: ({ c }) => c.json({ error: 'Custom error' }, 403),
    })

    const app = new Hono()

    app.use(
      '*',
      permix.setupMiddleware(() => ({
        post: { create: false, read: false, update: false },
        user: { delete: false },
      }))
    )

    app.post('/posts', permix.checkMiddleware('post.create'), (c) =>
      c.json({ success: true })
    )

    const res = await app.request('/posts', { method: 'POST' })
    expect(res.status).toBe(403)
    await expect(res.json()).resolves.toStrictEqual({ error: 'Custom error' })
  })

  it('should work with custom error and params', async () => {
    const permix = createPermix<PermissionsDefinition>({
      onForbidden: ({ c, path }) =>
        c.json({ error: `You do not have permission for ${path}` }, 403),
    })

    const app = new Hono()

    app.use(
      '*',
      permix.setupMiddleware(() => ({
        post: { create: false, read: false, update: false },
        user: { delete: false },
      }))
    )

    app.post('/posts', permix.checkMiddleware('post.create'), (c) =>
      c.json({ success: true })
    )

    const res = await app.request('/posts', { method: 'POST' })
    expect(res.status).toBe(403)
    await expect(res.json()).resolves.toStrictEqual({
      error: 'You do not have permission for post.create',
    })
  })

  it('should pass data through to a rule callback', async () => {
    const permix = createPermix<PostWithData>()

    const app = new Hono()

    app.use(
      permix.setupMiddleware({
        post: { create: (post) => post?.authorId === '1' },
      })
    )

    app.post(
      '/posts',
      permix.checkMiddleware('post.create', { id: 'a', authorId: '1' }),
      (c) => c.json({ success: true })
    )

    const res = await app.request('/posts', { method: 'POST' })
    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toStrictEqual({ success: true })
  })

  it('should work with checker callback form', async () => {
    const app = new Hono()

    app.use(
      permix.setupMiddleware({
        post: { create: true, read: true, update: false },
        user: { delete: true },
      })
    )

    app.post(
      '/posts',
      permix.checkMiddleware((c) => c('post.create') && c('user.delete')),
      (c) => c.json({ success: true })
    )

    const res = await app.request('/posts', { method: 'POST' })
    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toStrictEqual({ success: true })
  })

  it('should work with template', async () => {
    const template = permix.template({
      post: { create: true, read: true, update: true },
      user: { delete: true },
    })

    const app = new Hono()

    app.use(permix.setupMiddleware(() => template()))

    app.post('/posts', permix.checkMiddleware('post.create'), (c) =>
      c.json({ success: true })
    )

    const res = await app.request('/posts', { method: 'POST' })
    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toStrictEqual({ success: true })
  })

  it('should dehydrate permissions', async () => {
    const template = permix.template({
      post: { create: true, read: false, update: true },
      user: { delete: false },
    })

    const app = new Hono()
    app.use(permix.setupMiddleware(() => template()))

    app.get('/dehydrate', (c) => c.json(permix.getOrThrow(c).dehydrate()))

    const res = await app.request('/dehydrate')
    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toStrictEqual({
      post: { create: true, read: false, update: true },
      user: { delete: false },
    })
  })

  it('should let two factories with different keys coexist on the same context', async () => {
    const admin = createPermix<PermissionsDefinition>().contextKey('admin')
    const guest = createPermix<PermissionsDefinition>().contextKey('guest')

    const app = new Hono()

    app.use(
      admin.setupMiddleware(() => ({
        post: { create: true, read: true, update: true },
        user: { delete: true },
      }))
    )
    app.use(
      guest.setupMiddleware(() => ({
        post: { create: false, read: true, update: false },
        user: { delete: false },
      }))
    )

    app.post('/admin', admin.checkMiddleware('post.create'), (c) =>
      c.json({ scope: 'admin' })
    )
    app.post('/guest', guest.checkMiddleware('post.create'), (c) =>
      c.json({ scope: 'guest' })
    )

    const adminResponse = await app.request('/admin', { method: 'POST' })
    expect(adminResponse.status).toBe(200)
    await expect(adminResponse.json()).resolves.toStrictEqual({
      scope: 'admin',
    })

    const guestResponse = await app.request('/guest', { method: 'POST' })
    expect(guestResponse.status).toBe(403)
    await expect(guestResponse.json()).resolves.toStrictEqual({
      error: 'Forbidden',
    })
  })

  it('should accept an explicit symbol key', async () => {
    const key = Symbol('my-permix')
    const permix = createPermix<PermissionsDefinition>().contextKey(key)

    const app = new Hono()

    app.use(
      permix.setupMiddleware({
        post: { create: true, read: true, update: true },
        user: { delete: true },
      })
    )

    app.get('/probe', (c) => c.json({ attached: permix.get(c) !== null }))

    const res = await app.request('/probe')
    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toStrictEqual({ attached: true })
  })
})

describe('get / getOrThrow', () => {
  const permix = createPermix<PermissionsDefinition>()

  it('should return null when setupMiddleware has not run', async () => {
    const app = new Hono()

    app.get('/', (c) => c.json({ result: permix.get(c) }))

    const res = await app.request('/')
    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toStrictEqual({ result: null })
  })

  it('should return the instance when setupMiddleware has run', async () => {
    const app = new Hono()

    app.use(
      permix.setupMiddleware({
        post: { create: true, read: true, update: true },
        user: { delete: true },
      })
    )

    app.get('/', (c) => {
      const p = permix.getOrThrow(c)
      return c.json({ hasCheck: typeof p.check === 'function' })
    })

    const res = await app.request('/')
    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toStrictEqual({ hasCheck: true })
  })

  it('getOrThrow should throw PermixNotFoundError when missing', async () => {
    const app = new Hono()

    app.get('/', (c) => {
      permix.getOrThrow(c)
      return c.json({ ok: true })
    })

    app.onError((err, c) => {
      if (err instanceof PermixNotFoundError) {
        return c.json({ error: err.message, name: err.name }, 500)
      }
      return c.json({ error: 'unknown' }, 500)
    })

    const res = await app.request('/')
    expect(res.status).toBe(500)
    await expect(res.json()).resolves.toStrictEqual({
      error:
        '[Permix]: Instance not found. Please setup the permix instance first.',
      name: 'PermixNotFoundError',
    })
  })
})

describe('checkMiddleware without setupMiddleware', () => {
  it('should throw PermixNotFoundError and reach Hono error middleware', async () => {
    const permix = createPermix<PermissionsDefinition>()

    const app = new Hono()

    app.post('/posts', permix.checkMiddleware('post.create'), (c) =>
      c.json({ success: true })
    )

    app.onError((err, c) => {
      if (err instanceof PermixNotFoundError) {
        return c.json({ error: err.message }, 500)
      }
      return c.json({ error: 'unknown' }, 500)
    })

    const res = await app.request('/posts', { method: 'POST' })
    expect(res.status).toBe(500)
    await expect(res.json()).resolves.toStrictEqual({
      error:
        '[Permix]: Instance not found. Please setup the permix instance first.',
    })
  })
})

describe('adapter-level hooks', () => {
  it('should fire setup, ready and check for every request', async () => {
    const permix = createPermix<PermissionsDefinition>()
    const events: string[] = []
    permix.hook('setup', () => events.push('setup'))
    permix.hook('ready', () => events.push('ready'))
    permix.hook('check', ({ path }) => events.push(`check:${path}`))

    const app = new Hono()
    app.use(
      permix.setupMiddleware({
        post: { create: true, read: false, update: false },
        user: { delete: false },
      })
    )
    app.get('/posts', permix.checkMiddleware('post.create'), (c) =>
      c.json({ success: true })
    )

    await app.request('/posts')
    await app.request('/posts')

    expect(events).toStrictEqual([
      'setup',
      'ready',
      'check:post.create',
      'setup',
      'ready',
      'check:post.create',
    ])
  })
})

describe('fail closed', () => {
  it('should respond with the default 403 when a custom onForbidden returns nothing', async () => {
    const permix = createPermix<PermissionsDefinition>({
      onForbidden: () => undefined,
    })
    const app = new Hono()
    let handled = false

    app.use(
      permix.setupMiddleware({
        post: { create: false, read: false, update: false },
        user: { delete: false },
      })
    )
    app.post('/posts', permix.checkMiddleware('post.create'), (c) => {
      handled = true
      return c.json({ success: true })
    })

    const res = await app.request('/posts', { method: 'POST' })

    expect(handled).toBe(false)
    expect(res.status).toBe(403)
    await expect(res.json()).resolves.toStrictEqual({ error: 'Forbidden' })
  })
})

describe('onForbidden assigning c.res', () => {
  it('should respond with the default 403 when onForbidden assigns c.res and returns nothing', async () => {
    const permix = createPermix<PermissionsDefinition>({
      onForbidden: ({ c }) => {
        c.res = new Response('ok')
      },
    })
    const app = new Hono()
    let handled = false
    app.use(
      permix.setupMiddleware({
        post: { create: false, read: false, update: false },
        user: { delete: false },
      })
    )
    app.post('/posts', permix.checkMiddleware('post.create'), (c) => {
      handled = true
      return c.json({ success: true })
    })

    const res = await app.request('/posts', { method: 'POST' })

    expect(handled).toBe(false)
    expect(res.status).toBe(403)
    await expect(res.json()).resolves.toStrictEqual({ error: 'Forbidden' })
  })

  it('should keep a Response returned by onForbidden', async () => {
    const permix = createPermix<PermissionsDefinition>({
      onForbidden: ({ c }) => c.text('Nope', 401),
    })
    const app = new Hono()
    app.use(
      permix.setupMiddleware({
        post: { create: false, read: false, update: false },
        user: { delete: false },
      })
    )
    app.post('/posts', permix.checkMiddleware('post.create'), (c) =>
      c.json({ success: true })
    )

    const res = await app.request('/posts', { method: 'POST' })

    expect(res.status).toBe(401)
    await expect(res.text()).resolves.toBe('Nope')
  })
})

describe('onForbidden non-Response result', () => {
  it('should respond with the default 403 when onForbidden returns null', async () => {
    const permix = createPermix<PermissionsDefinition>({
      // @ts-expect-error -- untyped callers can return anything
      onForbidden: () => null,
    })
    const app = new Hono()
    app.use(
      permix.setupMiddleware({
        post: { create: false, read: false, update: false },
        user: { delete: false },
      })
    )
    app.post('/posts', permix.checkMiddleware('post.create'), (c) =>
      c.json({ success: true })
    )

    const res = await app.request('/posts', { method: 'POST' })

    expect(res.status).toBe(403)
    await expect(res.json()).resolves.toStrictEqual({ error: 'Forbidden' })
  })
})

describe('contextKey typing', () => {
  it('should keep the factory type and allow chaining', () => {
    const permix: HonoPermix<PermissionsDefinition> =
      createPermix<PermissionsDefinition>().contextKey('a').contextKey('b')

    expect(permix.key).toBe('b')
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

describe('typed Env', () => {
  interface AppEnv {
    Variables: { user: { id: string } }
  }

  const auth = createMiddleware<AppEnv>(async (c, next) => {
    c.set('user', { id: c.req.header('x-user') ?? '' })
    await next()
  })

  it('should type `c` with an explicit Env on setupMiddleware', async () => {
    const permix = createPermix<PermissionsDefinition>()
    const app = new Hono<AppEnv>()

    app.use(auth)
    app.use(
      permix.setupMiddleware<AppEnv>(({ c }) => {
        expectTypeOf(c.get('user').id).toEqualTypeOf<string>()
        // @ts-expect-error not a declared variable
        c.get('usr')
        const isAdmin = c.get('user').id === 'admin'
        return {
          post: { create: isAdmin, read: true, update: isAdmin },
          user: { delete: isAdmin },
        }
      })
    )
    app.post('/posts', permix.checkMiddleware<AppEnv>('post.create'), (c) =>
      c.json({ id: c.get('user').id })
    )

    const allowed = await app.request('/posts', {
      method: 'POST',
      headers: { 'x-user': 'admin' },
    })
    expect(allowed.status).toBe(200)
    await expect(allowed.json()).resolves.toStrictEqual({ id: 'admin' })

    const denied = await app.request('/posts', {
      method: 'POST',
      headers: { 'x-user': 'guest' },
    })
    expect(denied.status).toBe(403)
  })

  it('should type `c` and onForbidden with an Env on createPermix', async () => {
    const permix = createPermix<PermissionsDefinition, AppEnv>({
      onForbidden: ({ c, path }) =>
        c.json({ user: c.get('user').id, path }, 403),
    })
    const app = new Hono<AppEnv>()

    app.use(auth)
    app.use(
      permix.setupMiddleware(({ c }) => {
        // @ts-expect-error not a declared variable
        c.get('usr')
        return {
          post: {
            create: c.get('user').id === 'admin',
            read: true,
            update: false,
          },
          user: { delete: false },
        }
      })
    )
    app.post('/posts', permix.checkMiddleware('post.create'), (c) =>
      c.json({ ok: true })
    )

    const res = await app.request('/posts', {
      method: 'POST',
      headers: { 'x-user': 'guest' },
    })
    expect(res.status).toBe(403)
    await expect(res.json()).resolves.toStrictEqual({
      user: 'guest',
      path: 'post.create',
    })
  })

  it('should leave `c` untyped without an Env (inference from app.use does not apply)', () => {
    const permix = createPermix<PermissionsDefinition>()
    const app = new Hono<AppEnv>()

    app.use(
      permix.setupMiddleware(({ c }) => {
        expectTypeOf(c.get('usr')).toBeAny()
        return {
          post: { create: false, read: false, update: false },
          user: { delete: false },
        }
      })
    )
  })

  it('should only accept a per-call Env that extends the factory Env', () => {
    interface OtherEnv {
      Variables: { tenant: string }
    }
    interface WiderEnv {
      Variables: { user: { id: string }; tenant: string }
    }
    const typed = createPermix<PermissionsDefinition, AppEnv>()
    const untyped = createPermix<PermissionsDefinition>()

    // @ts-expect-error `onForbidden` is typed with `AppEnv`, unrelated here
    typed.checkMiddleware<OtherEnv>('post.create')
    typed.checkMiddleware<WiderEnv>('post.create')
    typed.checkMiddleware<AppEnv>('post.create')
    // The default `any` factory Env accepts any explicit per-call Env.
    expectTypeOf(
      untyped.checkMiddleware<OtherEnv>('post.create')
    ).toEqualTypeOf<MiddlewareHandler<OtherEnv>>()
  })

  it('should keep contextKey factories typed with the Env', () => {
    const permix: HonoPermix<PermissionsDefinition, AppEnv> = createPermix<
      PermissionsDefinition,
      AppEnv
    >().contextKey('typed')

    expect(permix.key).toBe('typed')
  })
})
