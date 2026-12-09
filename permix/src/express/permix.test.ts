import type { ErrorRequestHandler } from 'express'
import express from 'express'
import request from 'supertest'
import { describe, expect, it } from 'vitest'

import type { ValidateDefinition } from '../core'
import { PermixNotFoundError } from '../core'
import type { ExpressPermix } from './permix'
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
    const app = express()

    app.use(
      permix.setupMiddleware({
        post: { create: true, read: false, update: false },
        user: { delete: false },
      })
    )

    app.post('/posts', permix.checkMiddleware('post.create'), (req, res) => {
      res.json({ success: true })
    })

    const response = await request(app)
      .post('/posts')
      .send({ title: 'Test Post' })

    expect(response.status).toBe(200)
    expect(response.body).toStrictEqual({ success: true })
  })

  it('should deny access when permission is not granted', async () => {
    const app = express()

    app.use(
      permix.setupMiddleware({
        post: { create: false, read: false, update: false },
        user: { delete: false },
      })
    )

    app.post('/posts', permix.checkMiddleware('post.create'), (req, res) => {
      res.json({ success: true })
    })

    const response = await request(app)
      .post('/posts')
      .send({ title: 'Test Post' })

    expect(response.status).toBe(403)
    expect(response.body).toStrictEqual({ error: 'Forbidden' })
  })

  it('should work with custom error handler', async () => {
    const permix = createPermix<PermissionsDefinition>({
      onForbidden: ({ res }) => {
        res.status(403).json({ error: 'Custom error' })
      },
    })

    const app = express()

    app.use(
      permix.setupMiddleware({
        post: { create: false, read: false, update: false },
        user: { delete: false },
      })
    )

    app.post('/posts', permix.checkMiddleware('post.create'), (req, res) => {
      res.json({ success: true })
    })

    const response = await request(app)
      .post('/posts')
      .send({ title: 'Test Post' })

    expect(response.status).toBe(403)
    expect(response.body).toStrictEqual({ error: 'Custom error' })
  })

  it('should work with custom error and params', async () => {
    const permix = createPermix<PermissionsDefinition>({
      onForbidden: ({ res, path }) => {
        res
          .status(403)
          .json({ error: `You do not have permission for ${path}` })
      },
    })

    const app = express()

    app.use(
      permix.setupMiddleware({
        post: { create: false, read: false, update: false },
        user: { delete: false },
      })
    )

    app.post('/posts', permix.checkMiddleware('post.create'), (req, res) => {
      res.json({ success: true })
    })

    const response = await request(app)
      .post('/posts')
      .send({ title: 'Test Post' })

    expect(response.status).toBe(403)
    expect(response.body).toStrictEqual({
      error: 'You do not have permission for post.create',
    })
  })

  it('should pass data through to a rule callback', async () => {
    const permix = createPermix<PostWithData>()

    const app = express()

    app.use(
      permix.setupMiddleware({
        post: {
          create: (post) => post?.authorId === '1',
        },
      })
    )

    app.post(
      '/posts',
      permix.checkMiddleware('post.create', { id: 'a', authorId: '1' }),
      (req, res) => {
        res.json({ success: true })
      }
    )

    const response = await request(app)
      .post('/posts')
      .send({ title: 'Test Post' })

    expect(response.status).toBe(200)
    expect(response.body).toStrictEqual({ success: true })
  })

  it('should work with checker callback form', async () => {
    const permix = createPermix<PermissionsDefinition>()

    const app = express()

    app.use(
      permix.setupMiddleware({
        post: { create: true, read: true, update: false },
        user: { delete: true },
      })
    )

    app.post(
      '/posts',
      permix.checkMiddleware((c) => c('post.create') && c('user.delete')),
      (req, res) => {
        res.json({ success: true })
      }
    )

    const response = await request(app)
      .post('/posts')
      .send({ title: 'Test Post' })

    expect(response.status).toBe(200)
    expect(response.body).toStrictEqual({ success: true })
  })

  it('should work with template', async () => {
    const template = permix.template({
      post: { create: true, read: true, update: true },
      user: { delete: true },
    })

    const app = express()

    app.use(permix.setupMiddleware(() => template()))

    app.post('/posts', permix.checkMiddleware('post.create'), (req, res) => {
      res.json({ success: true })
    })

    const response = await request(app)
      .post('/posts')
      .send({ title: 'Test Post' })

    expect(response.status).toBe(200)
    expect(response.body).toStrictEqual({ success: true })
  })

  it('should dehydrate permissions', async () => {
    const template = permix.template({
      post: { create: true, read: false, update: true },
      user: { delete: false },
    })

    const app = express()
    app.use(permix.setupMiddleware(() => template()))

    app.get('/dehydrate', (req, res) => {
      res.json(permix.getOrThrow(req).dehydrate())
    })

    const response = await request(app).get('/dehydrate')

    expect(response.status).toBe(200)
    expect(response.body).toStrictEqual({
      post: { create: true, read: false, update: true },
      user: { delete: false },
    })
  })

  it('should let two factories with different keys coexist on the same request', async () => {
    const admin = createPermix<PermissionsDefinition>().contextKey('admin')
    const guest = createPermix<PermissionsDefinition>().contextKey('guest')

    const app = express()

    app.use(
      admin.setupMiddleware({
        post: { create: true, read: true, update: true },
        user: { delete: true },
      })
    )
    app.use(
      guest.setupMiddleware({
        post: { create: false, read: true, update: false },
        user: { delete: false },
      })
    )

    app.post('/admin', admin.checkMiddleware('post.create'), (req, res) => {
      res.json({ scope: 'admin' })
    })
    app.post('/guest', guest.checkMiddleware('post.create'), (req, res) => {
      res.json({ scope: 'guest' })
    })

    const adminResponse = await request(app).post('/admin')
    expect(adminResponse.status).toBe(200)
    expect(adminResponse.body).toStrictEqual({ scope: 'admin' })

    const guestResponse = await request(app).post('/guest')
    expect(guestResponse.status).toBe(403)
    expect(guestResponse.body).toStrictEqual({ error: 'Forbidden' })
  })

  it('should default to a per-instance symbol so two factories without a key do not collide', async () => {
    const first = createPermix<PermissionsDefinition>()
    const second = createPermix<PermissionsDefinition>()

    const app = express()

    app.use(
      first.setupMiddleware({
        post: { create: true, read: true, update: true },
        user: { delete: true },
      })
    )
    app.use(
      second.setupMiddleware({
        post: { create: false, read: false, update: false },
        user: { delete: false },
      })
    )

    app.post('/first', first.checkMiddleware('post.create'), (req, res) => {
      res.json({ ok: true })
    })
    app.post('/second', second.checkMiddleware('post.create'), (req, res) => {
      res.json({ ok: true })
    })

    const firstResponse = await request(app).post('/first')
    expect(firstResponse.status).toBe(200)

    const secondResponse = await request(app).post('/second')
    expect(secondResponse.status).toBe(403)
  })

  it('should accept an explicit symbol key', async () => {
    const key = Symbol('my-permix')
    const permix = createPermix<PermissionsDefinition>().contextKey(key)

    const app = express()

    app.use(
      permix.setupMiddleware({
        post: { create: true, read: true, update: true },
        user: { delete: true },
      })
    )

    app.get('/probe', (req, res) => {
      res.json({ attached: Boolean(Reflect.get(req, key)) })
    })

    const response = await request(app).get('/probe')
    expect(response.status).toBe(200)
    expect(response.body).toStrictEqual({ attached: true })
  })
})

describe('get / getOrThrow', () => {
  const permix = createPermix<PermissionsDefinition>()

  it('should return null when setupMiddleware has not run', async () => {
    const app = express()

    app.get('/', (req, res) => {
      const p = permix.get(req)
      res.json({ result: p })
    })

    const response = await request(app).get('/')
    expect(response.status).toBe(200)
    expect(response.body).toStrictEqual({ result: null })
  })

  it('should return the instance when setupMiddleware has run', async () => {
    const app = express()

    app.use(
      permix.setupMiddleware({
        post: { create: true, read: true, update: true },
        user: { delete: true },
      })
    )

    app.get('/', (req, res) => {
      const p = permix.getOrThrow(req)
      res.json({ hasCheck: typeof p.check === 'function' })
    })

    const response = await request(app).get('/')
    expect(response.status).toBe(200)
    expect(response.body).toStrictEqual({ hasCheck: true })
  })

  it('getOrThrow should throw PermixNotFoundError when missing', async () => {
    const app = express()

    app.get('/', (req, _res) => {
      permix.getOrThrow(req)
    })

    const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
      if (err instanceof PermixNotFoundError) {
        res.status(500).json({ error: err.message, name: err.name })
        return
      }
      res.status(500).json({ error: 'unknown' })
    }
    app.use(errorHandler)

    const response = await request(app).get('/')
    expect(response.status).toBe(500)
    expect(response.body).toStrictEqual({
      error:
        '[Permix]: Instance not found. Please setup the permix instance first.',
      name: 'PermixNotFoundError',
    })
  })

  it('getRules should return null when setupMiddleware has not run', async () => {
    const app = express()

    app.get('/', (req, res) => {
      res.json({ rules: permix.getRules(req) })
    })

    const response = await request(app).get('/')
    expect(response.status).toBe(200)
    expect(response.body).toStrictEqual({ rules: null })
  })

  it('getRules should return the current rules when setupMiddleware has run', async () => {
    const app = express()

    app.use(
      permix.setupMiddleware({
        post: { create: true, read: false, update: false },
        user: { delete: true },
      })
    )

    app.get('/', (req, res) => {
      res.json({ rules: permix.getRules(req) })
    })

    const response = await request(app).get('/')
    expect(response.status).toBe(200)
    expect(response.body).toStrictEqual({
      rules: {
        post: { create: true, read: false, update: false },
        user: { delete: true },
      },
    })
  })
})

describe('checkMiddleware without setupMiddleware', () => {
  it('should call next(PermixNotFoundError) and reach Express error middleware', async () => {
    const permix = createPermix<PermissionsDefinition>()

    const app = express()

    app.post('/posts', permix.checkMiddleware('post.create'), (req, res) => {
      res.json({ success: true })
    })

    const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
      if (err instanceof PermixNotFoundError) {
        res.status(500).json({ error: err.message })
        return
      }
      res.status(500).json({ error: 'unknown' })
    }
    app.use(errorHandler)

    const response = await request(app).post('/posts')
    expect(response.status).toBe(500)
    expect(response.body).toStrictEqual({
      error:
        '[Permix]: Instance not found. Please setup the permix instance first.',
    })
  })
})

describe('onForbidden receives next', () => {
  it('should allow onForbidden to forward to Express error middleware via next(err)', async () => {
    const permix = createPermix<PermissionsDefinition>({
      onForbidden: ({ next, path }) => {
        next(new Error(`Forbidden: ${path}`))
      },
    })

    const app = express()

    app.use(
      permix.setupMiddleware({
        post: { create: false, read: false, update: false },
        user: { delete: false },
      })
    )

    app.post('/posts', permix.checkMiddleware('post.create'), (req, res) => {
      res.json({ success: true })
    })

    const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
      res.status(403).json({ customError: err.message })
    }
    app.use(errorHandler)

    const response = await request(app).post('/posts')
    expect(response.status).toBe(403)
    expect(response.body).toStrictEqual({
      customError: 'Forbidden: post.create',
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

  it('should forward a failing setup callback to next(err)', async () => {
    const permix = createPermix<PermissionsDefinition>()
    const app = express()

    app.use(
      permix.setupMiddleware(async () => {
        throw new Error('session lookup failed')
      })
    )
    app.get('/posts', (_req, res) => {
      res.json({ ok: true })
    })
    const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
      res.status(500).json({ error: err.message })
    }
    app.use(errorHandler)

    const response = await request(app).get('/posts')

    expect(response.status).toBe(500)
    expect(response.body).toStrictEqual({ error: 'session lookup failed' })
  })
})

describe('setup callback context', () => {
  it('should receive req and res but not next', async () => {
    const permix = createPermix<PermissionsDefinition>()
    const app = express()
    let calls = 0

    app.use(
      permix.setupMiddleware((context) => {
        expect(Object.keys(context).toSorted()).toStrictEqual(['req', 'res'])
        // @ts-expect-error setup callbacks do not receive `next`
        expect(context.next).toBeUndefined()
        return {
          post: { create: false, read: true, update: false },
          user: { delete: false },
        }
      })
    )
    app.get('/posts', (_req, res) => {
      calls++
      res.json({ ok: true })
    })

    const response = await request(app).get('/posts')

    expect(response.status).toBe(200)
    expect(calls).toBe(1)
  })
})

describe('adapter-level hooks', () => {
  it('should fire setup, ready and check for every request', async () => {
    const permix = createPermix<PermissionsDefinition>()
    const events: string[] = []
    permix.hook('setup', () => events.push('setup'))
    permix.hook('ready', () => events.push('ready'))
    permix.hook('check', ({ path }) => events.push(`check:${path}`))

    const app = express()
    app.use(
      permix.setupMiddleware({
        post: { create: true, read: false, update: false },
        user: { delete: false },
      })
    )
    app.get('/posts', permix.checkMiddleware('post.create'), (req, res) => {
      res.json({ success: true })
    })

    await request(app).get('/posts')
    await request(app).get('/posts')

    expect(events).toStrictEqual([
      'setup',
      'ready',
      'check:post.create',
      'setup',
      'ready',
      'check:post.create',
    ])
  })

  it('should fire hookOnce listeners for the first request only', async () => {
    const permix = createPermix<PermissionsDefinition>()
    let readyCount = 0
    permix.hookOnce('ready', () => {
      readyCount++
    })

    const app = express()
    app.use(
      permix.setupMiddleware({
        post: { create: true, read: false, update: false },
        user: { delete: false },
      })
    )
    app.get('/posts', (req, res) => {
      res.json({ success: true })
    })

    await request(app).get('/posts')
    await request(app).get('/posts')

    expect(readyCount).toBe(1)
  })
})

describe('contextKey typing', () => {
  it('should keep the factory type and allow chaining', () => {
    const permix: ExpressPermix<PermissionsDefinition> =
      createPermix<PermissionsDefinition>().contextKey('a').contextKey('b')

    expect(permix.key).toBe('b')
  })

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

  it('should not share hooks between factories', async () => {
    const base = createPermix<PermissionsDefinition>()
    const events: string[] = []
    base.hook('ready', () => events.push('base'))
    const scoped = base.contextKey('scoped')
    scoped.hook('ready', () => events.push('scoped'))

    const app = express()
    app.use(
      scoped.setupMiddleware({
        post: { create: true, read: true, update: true },
        user: { delete: true },
      })
    )
    app.get('/posts', (req, res) => {
      res.json({ base: base.get(req), scoped: !!scoped.get(req) })
    })

    const response = await request(app).get('/posts')

    expect(response.body).toStrictEqual({ base: null, scoped: true })
    expect(events).toStrictEqual(['scoped'])
  })
})

describe('falsy thrown values', () => {
  it('should not let a rule that throws undefined reach the route', async () => {
    const permix = createPermix<PermissionsDefinition>()
    const app = express()
    let reached = false
    const errors: unknown[] = []

    app.use(
      permix.setupMiddleware({
        post: {
          create: () => {
            // oxlint-disable-next-line no-throw-literal -- reproduces untyped code
            throw undefined
          },
          read: true,
          update: true,
        },
        user: { delete: true },
      })
    )
    app.post('/posts', permix.checkMiddleware('post.create'), (_req, res) => {
      reached = true
      res.json({ ok: true })
    })
    const onError: ErrorRequestHandler = (error, _req, res, _next) => {
      errors.push(error)
      res.status(500).json({ error: 'failed' })
    }
    app.use(onError)

    const response = await request(app).post('/posts')

    expect(reached).toBe(false)
    expect(response.status).toBe(500)
    expect(errors[0]).toBeInstanceOf(Error)
  })
})
