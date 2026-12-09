import { describe, expect, it, vi } from 'vitest'

import type { ValidateDefinition } from '../core'
import { PermixNotFoundError } from '../core'
import type { ServerPermix } from './permix'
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

function createMockRequest(): Request {
  return new Request('https://example.com')
}

function createMockNext(response = new Response('ok')) {
  return vi.fn(() => response)
}

describe(createPermix, () => {
  const permix = createPermix<PermissionsDefinition>()

  it('should throw ts error', () => {
    // @ts-expect-error path does not exist
    permix.checkMiddleware('post.delete')
  })

  it('should allow access when permission is granted', async () => {
    const req = createMockRequest()
    const next = createMockNext()

    await permix.setupMiddleware({
      post: { create: true, read: false, update: false },
      user: { delete: false },
    })(req, next)

    const result = await permix.checkMiddleware('post.create')(req, next)

    expect(result?.status).toBe(200)
    expect(next).toHaveBeenCalledTimes(2)
    expect(next).toHaveBeenLastCalledWith()
  })

  it('should deny access when permission is not granted', async () => {
    const req = createMockRequest()
    const next = createMockNext()

    await permix.setupMiddleware({
      post: { create: false, read: false, update: false },
      user: { delete: false },
    })(req, next)

    const result = await permix.checkMiddleware('post.create')(req, next)

    expect(result?.status).toBe(403)
    await expect(result?.text()).resolves.toBe(
      JSON.stringify({ error: 'Forbidden' })
    )
  })

  it('should work with custom error handler', async () => {
    const permix = createPermix<PermissionsDefinition>({
      onForbidden: () =>
        new Response(JSON.stringify({ error: 'Custom error' }), {
          status: 403,
          headers: { 'Content-Type': 'application/json' },
        }),
    })

    const req = createMockRequest()
    const next = createMockNext()

    await permix.setupMiddleware({
      post: { create: false, read: false, update: false },
      user: { delete: false },
    })(req, next)

    const result = await permix.checkMiddleware('post.create')(req, next)

    expect(result?.status).toBe(403)
    await expect(result?.text()).resolves.toBe(
      JSON.stringify({ error: 'Custom error' })
    )
  })

  it('should work with custom error and params', async () => {
    const permix = createPermix<PermissionsDefinition>({
      onForbidden: ({ path }) =>
        new Response(
          JSON.stringify({ error: `You do not have permission for ${path}` }),
          {
            status: 403,
            headers: { 'Content-Type': 'application/json' },
          }
        ),
    })

    const req = createMockRequest()
    const next = createMockNext()

    await permix.setupMiddleware({
      post: { create: false, read: false, update: false },
      user: { delete: false },
    })(req, next)

    const result = await permix.checkMiddleware('post.create')(req, next)

    expect(result?.status).toBe(403)
    await expect(result?.text()).resolves.toBe(
      JSON.stringify({ error: 'You do not have permission for post.create' })
    )
  })

  it('should pass data through to a rule callback', async () => {
    const permix = createPermix<PostWithData>()

    const req = createMockRequest()
    const next = createMockNext()

    await permix.setupMiddleware({
      post: {
        create: (post) => post?.authorId === '1',
      },
    })(req, next)

    const result = await permix.checkMiddleware('post.create', {
      id: 'a',
      authorId: '1',
    })(req, next)

    expect(result?.status).toBe(200)
  })

  it('should work with checker callback form', async () => {
    const permix = createPermix<PermissionsDefinition>()

    const req = createMockRequest()
    const next = createMockNext()

    await permix.setupMiddleware({
      post: { create: true, read: true, update: false },
      user: { delete: true },
    })(req, next)

    const result = await permix.checkMiddleware(
      (c) => c('post.create') && c('user.delete')
    )(req, next)

    expect(result?.status).toBe(200)
  })

  it('should work with template', async () => {
    const template = permix.template({
      post: { create: true, read: true, update: true },
      user: { delete: true },
    })

    const req = createMockRequest()
    const next = createMockNext()

    await permix.setupMiddleware(() => template())(req, next)

    const result = await permix.checkMiddleware('post.create')(req, next)

    expect(result?.status).toBe(200)
  })

  it('should dehydrate permissions', async () => {
    const template = permix.template({
      post: { create: true, read: false, update: true },
      user: { delete: false },
    })

    const req = createMockRequest()
    const next = createMockNext()

    await permix.setupMiddleware(() => template())(req, next)

    expect(permix.getOrThrow(req).dehydrate()).toStrictEqual({
      post: { create: true, read: false, update: true },
      user: { delete: false },
    })
  })

  it('should let two factories with different keys coexist on the same request', async () => {
    const admin = createPermix<PermissionsDefinition>().contextKey('admin')
    const guest = createPermix<PermissionsDefinition>().contextKey('guest')

    const req = createMockRequest()
    const next = createMockNext()

    await admin.setupMiddleware({
      post: { create: true, read: true, update: true },
      user: { delete: true },
    })(req, next)
    await guest.setupMiddleware({
      post: { create: false, read: true, update: false },
      user: { delete: false },
    })(req, next)

    const adminNext = createMockNext()
    const adminResult = await admin.checkMiddleware('post.create')(
      req,
      adminNext
    )
    expect(adminResult?.status).toBe(200)
    expect(adminNext).toHaveBeenCalledWith()

    const guestNext = createMockNext()
    const guestResult = await guest.checkMiddleware('post.create')(
      req,
      guestNext
    )
    expect(guestResult?.status).toBe(403)
    expect(guestNext).not.toHaveBeenCalled()
  })

  it('should default to a per-instance symbol so two factories without a key do not collide', async () => {
    const first = createPermix<PermissionsDefinition>()
    const second = createPermix<PermissionsDefinition>()

    const req = createMockRequest()
    const next = createMockNext()

    await first.setupMiddleware({
      post: { create: true, read: true, update: true },
      user: { delete: true },
    })(req, next)
    await second.setupMiddleware({
      post: { create: false, read: false, update: false },
      user: { delete: false },
    })(req, next)

    const firstNext = createMockNext()
    const firstResult = await first.checkMiddleware('post.create')(
      req,
      firstNext
    )
    expect(firstResult?.status).toBe(200)

    const secondNext = createMockNext()
    const secondResult = await second.checkMiddleware('post.create')(
      req,
      secondNext
    )
    expect(secondResult?.status).toBe(403)
  })

  it('should accept an explicit symbol key', async () => {
    const key = Symbol('my-permix')
    const permix = createPermix<PermissionsDefinition>().contextKey(key)

    const req = createMockRequest()
    const next = createMockNext()

    await permix.setupMiddleware({
      post: { create: true, read: true, update: true },
      user: { delete: true },
    })(req, next)

    expect(Boolean(Reflect.get(req, key))).toBe(true)
  })
})

describe('get / getOrThrow', () => {
  const permix = createPermix<PermissionsDefinition>()

  it('should return null when setupMiddleware has not run', () => {
    const req = createMockRequest()
    expect(permix.get(req)).toBeNull()
  })

  it('should return the instance when setupMiddleware has run', async () => {
    const req = createMockRequest()
    const next = createMockNext()

    await permix.setupMiddleware({
      post: { create: true, read: true, update: true },
      user: { delete: true },
    })(req, next)

    const p = permix.getOrThrow(req)
    expect(p.check).toBeTypeOf('function')
  })

  it('getOrThrow should throw PermixNotFoundError when missing', () => {
    const req = createMockRequest()
    expect(() => permix.getOrThrow(req)).toThrow(PermixNotFoundError)
  })
})

describe('checkMiddleware without setupMiddleware', () => {
  it('should throw PermixNotFoundError', async () => {
    const permix = createPermix<PermissionsDefinition>()

    const req = createMockRequest()
    const next = createMockNext()

    await expect(
      permix.checkMiddleware('post.create')(req, next)
    ).rejects.toBeInstanceOf(PermixNotFoundError)
    expect(next).not.toHaveBeenCalled()
  })
})

describe('onForbidden receives next', () => {
  it('should allow onForbidden to throw custom errors', async () => {
    const permix = createPermix<PermissionsDefinition>({
      onForbidden: ({ path }) => {
        throw new Error(`Forbidden: ${path}`)
      },
    })

    const req = createMockRequest()
    const next = createMockNext()

    await permix.setupMiddleware({
      post: { create: false, read: false, update: false },
      user: { delete: false },
    })(req, next)

    await expect(
      permix.checkMiddleware('post.create')(req, next)
    ).rejects.toMatchObject({
      message: 'Forbidden: post.create',
    })
  })
})

describe('srvx-style middleware composition', () => {
  it('should compose setup and check middleware like srvx', async () => {
    const permix = createPermix<PermissionsDefinition>()

    const fetch = (req: Request) =>
      permix.checkMiddleware('post.create')(req, () =>
        Response.json({ ok: true })
      )

    const middleware = [
      permix.setupMiddleware({
        post: { create: true, read: false, update: false },
        user: { delete: false },
      }),
    ]

    const run = async (req: Request) => {
      let index = 0
      const dispatch = async (): Promise<Response> => {
        const handler = middleware[index++]
        if (handler) {
          return await handler(req, dispatch)
        }
        return await fetch(req)
      }
      return await dispatch()
    }

    const res = await run(createMockRequest())
    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toStrictEqual({ ok: true })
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
})

describe('onForbidden fallback', () => {
  const denied = {
    post: { create: false, read: false, update: false },
    user: { delete: false },
  }

  it('should send the default 403 when onForbidden returns nothing', async () => {
    const log = vi.fn()
    const permix = createPermix<PermissionsDefinition>({
      onForbidden: ({ path }) => {
        log(path)
      },
    })
    const req = createMockRequest()
    const next = createMockNext()

    await permix.setupMiddleware(denied)(req, next)
    next.mockClear()
    const res = await permix.checkMiddleware('post.create')(req, next)

    expect(log).toHaveBeenCalledWith('post.create')
    expect(res.status).toBe(403)
    expect(next).not.toHaveBeenCalled()
  })

  it('should let the request through when onForbidden returns next()', async () => {
    const permix = createPermix<PermissionsDefinition>({
      onForbidden: ({ next }) => next(),
    })
    const req = createMockRequest()
    const next = createMockNext(new Response('passed'))

    await permix.setupMiddleware(denied)(req, next)
    const res = await permix.checkMiddleware('post.create')(req, next)

    await expect(res.text()).resolves.toBe('passed')
  })
})

describe('contextKey that cannot be stored', () => {
  it('should throw a PermixError for a getter-only Request property', async () => {
    const permix = createPermix<PermissionsDefinition>().contextKey('url')

    await expect(
      permix.setupMiddleware({
        post: { create: true, read: true, update: true },
        user: { delete: true },
      })(createMockRequest(), createMockNext())
    ).rejects.toThrow(/contextKey/)
  })
})

describe('contextKey typing', () => {
  it('should keep the factory type and allow chaining', () => {
    const permix: ServerPermix<PermissionsDefinition> =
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
})
