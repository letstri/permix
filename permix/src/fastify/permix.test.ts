import Fastify from 'fastify'
import type { FastifyRequest } from 'fastify'
import { describe, expect, it } from 'vitest'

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
    const app = Fastify()

    await app.register(
      permix.setupMiddleware({
        post: { create: true, read: false, update: false },
        user: { delete: false },
      })
    )

    app.post(
      '/posts',
      { preHandler: permix.checkMiddleware('post.create') },
      (req, reply) => {
        reply.send({ success: true })
      }
    )

    const response = await app.inject({ method: 'POST', url: '/posts' })
    expect(response.statusCode).toBe(200)
    expect(response.json()).toStrictEqual({ success: true })
  })

  it('should deny access when permission is not granted', async () => {
    const app = Fastify()

    await app.register(
      permix.setupMiddleware(() => ({
        post: { create: false, read: false, update: false },
        user: { delete: false },
      }))
    )

    app.post(
      '/posts',
      { preHandler: permix.checkMiddleware('post.create') },
      (req, reply) => {
        reply.send({ success: true })
      }
    )

    const response = await app.inject({ method: 'POST', url: '/posts' })
    expect(response.statusCode).toBe(403)
    expect(response.json()).toStrictEqual({ error: 'Forbidden' })
  })

  it('should work with custom error handler', async () => {
    const permix = createPermix<PermissionsDefinition>({
      onForbidden: ({ reply }) => {
        reply.status(403).send({ error: 'Custom error' })
      },
    })

    const app = Fastify()

    await app.register(
      permix.setupMiddleware(() => ({
        post: { create: false, read: false, update: false },
        user: { delete: false },
      }))
    )

    app.post(
      '/posts',
      { preHandler: permix.checkMiddleware('post.create') },
      (req, reply) => {
        reply.send({ success: true })
      }
    )

    const response = await app.inject({ method: 'POST', url: '/posts' })
    expect(response.statusCode).toBe(403)
    expect(response.json()).toStrictEqual({ error: 'Custom error' })
  })

  it('should work with custom error and params', async () => {
    const permix = createPermix<PermissionsDefinition>({
      onForbidden: ({ reply, path }) => {
        reply
          .status(403)
          .send({ error: `You do not have permission for ${path}` })
      },
    })

    const app = Fastify()

    await app.register(
      permix.setupMiddleware(() => ({
        post: { create: false, read: false, update: false },
        user: { delete: false },
      }))
    )

    app.post(
      '/posts',
      { preHandler: permix.checkMiddleware('post.create') },
      (req, reply) => {
        reply.send({ success: true })
      }
    )

    const response = await app.inject({ method: 'POST', url: '/posts' })
    expect(response.statusCode).toBe(403)
    expect(response.json()).toStrictEqual({
      error: 'You do not have permission for post.create',
    })
  })

  it('should pass data through to a rule callback', async () => {
    const permix = createPermix<PostWithData>()

    const app = Fastify()

    await app.register(
      permix.setupMiddleware({
        post: { create: (post) => post?.authorId === '1' },
      })
    )

    app.post(
      '/posts',
      {
        preHandler: permix.checkMiddleware('post.create', {
          id: 'a',
          authorId: '1',
        }),
      },
      (req, reply) => {
        reply.send({ success: true })
      }
    )

    const response = await app.inject({ method: 'POST', url: '/posts' })
    expect(response.statusCode).toBe(200)
    expect(response.json()).toStrictEqual({ success: true })
  })

  it('should work with checker callback form', async () => {
    const permix = createPermix<PermissionsDefinition>()

    const app = Fastify()

    await app.register(
      permix.setupMiddleware({
        post: { create: true, read: true, update: false },
        user: { delete: true },
      })
    )

    app.post(
      '/posts',
      {
        preHandler: permix.checkMiddleware(
          (c) => c('post.create') && c('user.delete')
        ),
      },
      (req, reply) => {
        reply.send({ success: true })
      }
    )

    const response = await app.inject({ method: 'POST', url: '/posts' })
    expect(response.statusCode).toBe(200)
    expect(response.json()).toStrictEqual({ success: true })
  })

  it('should work with template', async () => {
    const template = permix.template({
      post: { create: true, read: true, update: true },
      user: { delete: true },
    })

    const app = Fastify()

    await app.register(permix.setupMiddleware(() => template()))

    app.post(
      '/posts',
      { preHandler: permix.checkMiddleware('post.create') },
      (req, reply) => {
        reply.send({ success: true })
      }
    )

    const response = await app.inject({ method: 'POST', url: '/posts' })
    expect(response.statusCode).toBe(200)
    expect(response.json()).toStrictEqual({ success: true })
  })

  it('should dehydrate permissions', async () => {
    const template = permix.template({
      post: { create: true, read: false, update: true },
      user: { delete: false },
    })

    const app = Fastify()
    await app.register(permix.setupMiddleware(() => template()))

    app.get('/dehydrate', (req, reply) => {
      reply.send(permix.getOrThrow(req).dehydrate())
    })

    const response = await app.inject({ method: 'GET', url: '/dehydrate' })
    expect(response.statusCode).toBe(200)
    expect(response.json()).toStrictEqual({
      post: { create: true, read: false, update: true },
      user: { delete: false },
    })
  })

  it('should let two factories with different keys coexist on the same request', async () => {
    const admin = createPermix<PermissionsDefinition>().contextKey('admin')
    const guest = createPermix<PermissionsDefinition>().contextKey('guest')

    const app = Fastify()

    await app.register(
      admin.setupMiddleware({
        post: { create: true, read: true, update: true },
        user: { delete: true },
      })
    )
    await app.register(
      guest.setupMiddleware({
        post: { create: false, read: true, update: false },
        user: { delete: false },
      })
    )

    app.post(
      '/admin',
      { preHandler: admin.checkMiddleware('post.create') },
      (req, reply) => {
        reply.send({ scope: 'admin' })
      }
    )
    app.post(
      '/guest',
      { preHandler: guest.checkMiddleware('post.create') },
      (req, reply) => {
        reply.send({ scope: 'guest' })
      }
    )

    const adminResponse = await app.inject({ method: 'POST', url: '/admin' })
    expect(adminResponse.statusCode).toBe(200)
    expect(adminResponse.json()).toStrictEqual({ scope: 'admin' })

    const guestResponse = await app.inject({ method: 'POST', url: '/guest' })
    expect(guestResponse.statusCode).toBe(403)
    expect(guestResponse.json()).toStrictEqual({ error: 'Forbidden' })
  })
})

describe('get / getOrThrow', () => {
  const permix = createPermix<PermissionsDefinition>()

  it('should return null when setupMiddleware has not run', async () => {
    const app = Fastify()

    app.get('/', (req, reply) => {
      reply.send({ result: permix.get(req) })
    })

    const response = await app.inject({ method: 'GET', url: '/' })
    expect(response.statusCode).toBe(200)
    expect(response.json()).toStrictEqual({ result: null })
  })

  it('should return the instance when setupMiddleware has run', async () => {
    const app = Fastify()

    await app.register(
      permix.setupMiddleware({
        post: { create: true, read: true, update: true },
        user: { delete: true },
      })
    )

    app.get('/', (req, reply) => {
      reply.send({
        hasCheck: typeof permix.getOrThrow(req).check === 'function',
      })
    })

    const response = await app.inject({ method: 'GET', url: '/' })
    expect(response.statusCode).toBe(200)
    expect(response.json()).toStrictEqual({ hasCheck: true })
  })

  it('getOrThrow should throw PermixNotFoundError when missing', async () => {
    const app = Fastify()

    app.setErrorHandler((error, req, reply) => {
      if (error instanceof PermixNotFoundError) {
        reply.status(500).send({ error: error.message, name: error.name })
        return
      }
      reply.status(500).send({ error: 'unknown' })
    })

    app.get('/', (req) => {
      permix.getOrThrow(req)
    })

    const response = await app.inject({ method: 'GET', url: '/' })
    expect(response.statusCode).toBe(500)
    expect(response.json()).toStrictEqual({
      error:
        '[Permix]: Instance not found. Please setup the permix instance first.',
      name: 'PermixNotFoundError',
    })
  })
})

describe('checkMiddleware without setupMiddleware', () => {
  it('should throw PermixNotFoundError and reach Fastify error handler', async () => {
    const permix = createPermix<PermissionsDefinition>()

    const app = Fastify()

    app.setErrorHandler((error, req, reply) => {
      if (error instanceof PermixNotFoundError) {
        reply.status(500).send({ error: error.message })
        return
      }
      reply.status(500).send({ error: 'unknown' })
    })

    app.post(
      '/posts',
      { preHandler: permix.checkMiddleware('post.create') },
      (req, reply) => {
        reply.send({ success: true })
      }
    )

    const response = await app.inject({ method: 'POST', url: '/posts' })
    expect(response.statusCode).toBe(500)
    expect(response.json()).toStrictEqual({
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

  it('should fail closed when a custom onForbidden does not reply', async () => {
    const permix = createPermix<PermissionsDefinition>({
      onForbidden: () => {},
    })
    const app = Fastify()

    await app.register(
      permix.setupMiddleware({
        post: { create: false, read: false, update: false },
        user: { delete: false },
      })
    )

    app.get(
      '/posts',
      { preHandler: permix.checkMiddleware('post.read') },
      async () => ({ secret: true })
    )

    const response = await app.inject({ method: 'GET', url: '/posts' })

    expect(response.statusCode).toBe(403)
    expect(response.json()).toStrictEqual({ error: 'Forbidden' })
  })
})

describe('denied requests with async onSend hooks', () => {
  const deny = {
    post: { create: false, read: false, update: false },
    user: { delete: false },
  }

  async function setupApp(
    permix: ReturnType<typeof createPermix<PermissionsDefinition>>
  ) {
    const app = Fastify()
    let handlerRuns = 0
    let onSendRuns = 0
    app.addHook('onSend', async (_request, _reply, payload) => {
      onSendRuns++
      await new Promise((resolve) => setTimeout(resolve, 5))
      return payload
    })
    await app.register(permix.setupMiddleware(deny))
    app.post(
      '/posts',
      { preHandler: permix.checkMiddleware('post.create') },
      async () => {
        handlerRuns++
        return { ok: true }
      }
    )
    return {
      app,
      handlerRuns: () => handlerRuns,
      onSendRuns: () => onSendRuns,
    }
  }

  it('should not run the route handler after the default 403', async () => {
    const { app, handlerRuns, onSendRuns } =
      await setupApp(createPermix<PermissionsDefinition>())

    const response = await app.inject({ method: 'POST', url: '/posts' })

    expect(response.statusCode).toBe(403)
    expect(handlerRuns()).toBe(0)
    // The default 403 is sent once, not re-sent while `onSend` is pending.
    expect(onSendRuns()).toBe(1)
  })

  it('should send only the custom onForbidden response', async () => {
    const { app, handlerRuns, onSendRuns } = await setupApp(
      createPermix<PermissionsDefinition>({
        onForbidden: ({ reply }) => {
          reply.status(401).send({ error: 'Custom' })
        },
      })
    )

    const response = await app.inject({ method: 'POST', url: '/posts' })

    expect(response.statusCode).toBe(401)
    expect(response.json()).toStrictEqual({ error: 'Custom' })
    expect(handlerRuns()).toBe(0)
    expect(onSendRuns()).toBe(1)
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

describe('setup hook option', () => {
  type WithUser = FastifyRequest & { user?: { role: string } }

  function rulesFor(request: FastifyRequest) {
    const isAdmin = (request as WithUser).user?.role === 'admin'
    return {
      post: { create: isAdmin, read: true, update: false },
      user: { delete: false },
    }
  }

  // Route-level `onRequest` auth, as with `onRequest: [app.authenticate]`.
  async function authenticate(request: FastifyRequest) {
    Object.assign(request, {
      user: { role: String(request.headers['x-role'] ?? 'guest') },
    })
  }

  async function createApp(
    hook?: 'onRequest' | 'preValidation' | 'preHandler'
  ) {
    const permix = createPermix<PermissionsDefinition>()
    const app = Fastify()
    await app.register(
      permix.setupMiddleware(({ request }) => rulesFor(request), { hook })
    )
    app.post(
      '/posts',
      {
        onRequest: [authenticate],
        preHandler: permix.checkMiddleware('post.create'),
      },
      async () => ({ ok: true })
    )
    return app
  }

  it('should resolve rules before route-level onRequest auth by default', async () => {
    const app = await createApp()
    const response = await app.inject({
      method: 'POST',
      url: '/posts',
      headers: { 'x-role': 'admin' },
    })

    expect(response.statusCode).toBe(403)
  })

  it.each(['preValidation', 'preHandler'] as const)(
    'should resolve rules after route-level onRequest auth with %s',
    async (hook) => {
      const app = await createApp(hook)

      const admin = await app.inject({
        method: 'POST',
        url: '/posts',
        headers: { 'x-role': 'admin' },
      })
      expect(admin.statusCode).toBe(200)
      expect(admin.json()).toStrictEqual({ ok: true })

      const guest = await app.inject({ method: 'POST', url: '/posts' })
      expect(guest.statusCode).toBe(403)
    }
  )

  it.each([
    ['onRequest', undefined],
    ['preValidation', 'author-1'],
    ['preHandler', 'author-1'],
  ] as const)('should see the parsed body with %s', async (hook, expected) => {
    const permix = createPermix<PermissionsDefinition>()
    const app = Fastify()
    let seen: unknown = 'not-called'
    await app.register(
      permix.setupMiddleware(
        ({ request }) => {
          seen = (request.body as { authorId?: string } | undefined)?.authorId
          return {
            post: { create: true, read: true, update: false },
            user: { delete: false },
          }
        },
        { hook }
      )
    )
    app.post(
      '/posts',
      { preHandler: permix.checkMiddleware('post.create') },
      async () => ({ ok: true })
    )

    const response = await app.inject({
      method: 'POST',
      url: '/posts',
      payload: { authorId: 'author-1' },
    })

    expect(response.statusCode).toBe(200)
    expect(seen).toBe(expected)
  })

  it('should run a preHandler setup before an app-level preHandler check added after it', async () => {
    const permix = createPermix<PermissionsDefinition>()
    const app = Fastify()
    await app.register(
      permix.setupMiddleware(
        {
          post: { create: false, read: true, update: false },
          user: { delete: false },
        },
        { hook: 'preHandler' }
      )
    )
    app.addHook('preHandler', permix.checkMiddleware('post.read'))
    app.get('/posts', async () => ({ ok: true }))

    const response = await app.inject({ method: 'GET', url: '/posts' })

    expect(response.statusCode).toBe(200)
    expect(response.json()).toStrictEqual({ ok: true })
  })
})
