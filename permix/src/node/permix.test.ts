import type { ServerResponse } from 'node:http'
import { IncomingMessage } from 'node:http'
import { Socket } from 'node:net'

import { describe, expect, it, vi } from 'vitest'

import type { ValidateDefinition } from '../core'
import { PermixError, PermixNotFoundError } from '../core'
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

function createMockRequest(): IncomingMessage {
  return new IncomingMessage(new Socket())
}

function createMockResponse(): ServerResponse {
  return {
    statusCode: 200,
    setHeader: vi.fn(),
    end: vi.fn(),
    getHeader: vi.fn(),
    writeHead: vi.fn(),
  } as unknown as ServerResponse
}

function createMockNext() {
  return vi.fn()
}

describe(createPermix, () => {
  const permix = createPermix<PermissionsDefinition>()

  it('should throw ts error', () => {
    // @ts-expect-error path does not exist
    permix.checkMiddleware('post.delete')
  })

  it('should allow access when permission is granted', async () => {
    const req = createMockRequest()
    const res = createMockResponse()
    const next = createMockNext()

    await permix.setupMiddleware({
      post: { create: true, read: false, update: false },
      user: { delete: false },
    })(req, res, next)

    await permix.checkMiddleware('post.create')(req, res, next)

    expect(res.statusCode).toBe(200)
    expect(next).toHaveBeenCalledTimes(2)
    expect(next).toHaveBeenLastCalledWith()
  })

  it('should deny access when permission is not granted', async () => {
    const req = createMockRequest()
    const res = createMockResponse()
    const next = createMockNext()

    await permix.setupMiddleware({
      post: { create: false, read: false, update: false },
      user: { delete: false },
    })(req, res, next)

    await permix.checkMiddleware('post.create')(req, res, next)

    expect(res.statusCode).toBe(403)
    expect(res.end).toHaveBeenCalledWith(JSON.stringify({ error: 'Forbidden' }))
  })

  it('should work with custom error handler', async () => {
    const permix = createPermix<PermissionsDefinition>({
      onForbidden: ({ res }) => {
        res.statusCode = 403
        res.setHeader('Content-Type', 'application/json')
        res.end(JSON.stringify({ error: 'Custom error' }))
      },
    })

    const req = createMockRequest()
    const res = createMockResponse()
    const next = createMockNext()

    await permix.setupMiddleware({
      post: { create: false, read: false, update: false },
      user: { delete: false },
    })(req, res, next)

    await permix.checkMiddleware('post.create')(req, res, next)

    expect(res.statusCode).toBe(403)
    expect(res.end).toHaveBeenCalledWith(
      JSON.stringify({ error: 'Custom error' })
    )
  })

  it('should work with custom error and params', async () => {
    const permix = createPermix<PermissionsDefinition>({
      onForbidden: ({ res, path }) => {
        res.statusCode = 403
        res.setHeader('Content-Type', 'application/json')
        res.end(
          JSON.stringify({ error: `You do not have permission for ${path}` })
        )
      },
    })

    const req = createMockRequest()
    const res = createMockResponse()
    const next = createMockNext()

    await permix.setupMiddleware({
      post: { create: false, read: false, update: false },
      user: { delete: false },
    })(req, res, next)

    await permix.checkMiddleware('post.create')(req, res, next)

    expect(res.statusCode).toBe(403)
    expect(res.end).toHaveBeenCalledWith(
      JSON.stringify({ error: 'You do not have permission for post.create' })
    )
  })

  it('should pass data through to a rule callback', async () => {
    const permix = createPermix<PostWithData>()

    const req = createMockRequest()
    const res = createMockResponse()
    const next = createMockNext()

    await permix.setupMiddleware({
      post: {
        create: (post) => post?.authorId === '1',
      },
    })(req, res, next)

    await permix.checkMiddleware('post.create', { id: 'a', authorId: '1' })(
      req,
      res,
      next
    )

    expect(res.statusCode).toBe(200)
  })

  it('should work with checker callback form', async () => {
    const permix = createPermix<PermissionsDefinition>()

    const req = createMockRequest()
    const res = createMockResponse()
    const next = createMockNext()

    await permix.setupMiddleware({
      post: { create: true, read: true, update: false },
      user: { delete: true },
    })(req, res, next)

    await permix.checkMiddleware((c) => c('post.create') && c('user.delete'))(
      req,
      res,
      next
    )

    expect(res.statusCode).toBe(200)
  })

  it('should work with template', async () => {
    const template = permix.template({
      post: { create: true, read: true, update: true },
      user: { delete: true },
    })

    const req = createMockRequest()
    const res = createMockResponse()
    const next = createMockNext()

    await permix.setupMiddleware(() => template())(req, res, next)

    await permix.checkMiddleware('post.create')(req, res, next)

    expect(res.statusCode).toBe(200)
  })

  it('should dehydrate permissions', async () => {
    const template = permix.template({
      post: { create: true, read: false, update: true },
      user: { delete: false },
    })

    const req = createMockRequest()
    const res = createMockResponse()
    const next = createMockNext()

    await permix.setupMiddleware(() => template())(req, res, next)

    expect(permix.getOrThrow(req).dehydrate()).toStrictEqual({
      post: { create: true, read: false, update: true },
      user: { delete: false },
    })
  })

  it('should let two factories with different keys coexist on the same request', async () => {
    const admin = createPermix<PermissionsDefinition>().contextKey('admin')
    const guest = createPermix<PermissionsDefinition>().contextKey('guest')

    const req = createMockRequest()
    const res = createMockResponse()
    const next = createMockNext()

    await admin.setupMiddleware({
      post: { create: true, read: true, update: true },
      user: { delete: true },
    })(req, res, next)
    await guest.setupMiddleware({
      post: { create: false, read: true, update: false },
      user: { delete: false },
    })(req, res, next)

    const adminRes = createMockResponse()
    const adminNext = createMockNext()
    await admin.checkMiddleware('post.create')(req, adminRes, adminNext)
    expect(adminRes.statusCode).toBe(200)
    expect(adminNext).toHaveBeenCalledWith()

    const guestRes = createMockResponse()
    const guestNext = createMockNext()
    await guest.checkMiddleware('post.create')(req, guestRes, guestNext)
    expect(guestRes.statusCode).toBe(403)
    expect(guestNext).not.toHaveBeenCalled()
  })

  it('should default to a per-instance symbol so two factories without a key do not collide', async () => {
    const first = createPermix<PermissionsDefinition>()
    const second = createPermix<PermissionsDefinition>()

    const req = createMockRequest()
    const res = createMockResponse()
    const next = createMockNext()

    await first.setupMiddleware({
      post: { create: true, read: true, update: true },
      user: { delete: true },
    })(req, res, next)
    await second.setupMiddleware({
      post: { create: false, read: false, update: false },
      user: { delete: false },
    })(req, res, next)

    const firstRes = createMockResponse()
    const firstNext = createMockNext()
    await first.checkMiddleware('post.create')(req, firstRes, firstNext)
    expect(firstRes.statusCode).toBe(200)

    const secondRes = createMockResponse()
    const secondNext = createMockNext()
    await second.checkMiddleware('post.create')(req, secondRes, secondNext)
    expect(secondRes.statusCode).toBe(403)
  })

  it('should accept an explicit symbol key', async () => {
    const key = Symbol('my-permix')
    const permix = createPermix<PermissionsDefinition>().contextKey(key)

    const req = createMockRequest()
    const res = createMockResponse()
    const next = createMockNext()

    await permix.setupMiddleware({
      post: { create: true, read: true, update: true },
      user: { delete: true },
    })(req, res, next)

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
    const res = createMockResponse()
    const next = createMockNext()

    await permix.setupMiddleware({
      post: { create: true, read: true, update: true },
      user: { delete: true },
    })(req, res, next)

    const p = permix.getOrThrow(req)
    expect(p.check).toBeTypeOf('function')
  })

  it('getOrThrow should throw PermixNotFoundError when missing', () => {
    const req = createMockRequest()
    expect(() => permix.getOrThrow(req)).toThrow(PermixNotFoundError)
  })
})

describe('checkMiddleware without setupMiddleware', () => {
  it('should call next(PermixNotFoundError)', async () => {
    const permix = createPermix<PermissionsDefinition>()

    const req = createMockRequest()
    const res = createMockResponse()
    const next = createMockNext()

    await permix.checkMiddleware('post.create')(req, res, next)

    expect(next).toHaveBeenCalledOnce()
    expect(next.mock.calls[0][0]).toBeInstanceOf(PermixNotFoundError)
  })
})

describe('onForbidden receives next', () => {
  it('should allow onForbidden to forward errors via next(err)', async () => {
    const permix = createPermix<PermissionsDefinition>({
      onForbidden: ({ next, path }) => {
        next(new Error(`Forbidden: ${path}`))
      },
    })

    const req = createMockRequest()
    const res = createMockResponse()
    const next = createMockNext()

    await permix.setupMiddleware({
      post: { create: false, read: false, update: false },
      user: { delete: false },
    })(req, res, next)

    await permix.checkMiddleware('post.create')(req, res, next)

    expect(next).toHaveBeenLastCalledWith(
      expect.objectContaining({ message: 'Forbidden: post.create' })
    )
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

describe('async next and sent responses', () => {
  const allowed = {
    post: { create: true, read: true, update: true },
    user: { delete: true },
  }

  it('should await an async next', async () => {
    const permix = createPermix<PermissionsDefinition>()
    const req = createMockRequest()
    const res = createMockResponse()
    let done = false

    await permix.setupMiddleware(allowed)(req, res, async () => {})
    await permix.checkMiddleware('post.read')(req, res, async () => {
      await new Promise((resolve) => setTimeout(resolve, 5))
      done = true
    })

    expect(done).toBe(true)
  })

  it('should only end the response when headers were already sent', async () => {
    const permix = createPermix<PermissionsDefinition>()
    const req = createMockRequest()
    const res = createMockResponse()
    Object.defineProperty(res, 'headersSent', { value: true })

    await permix.setupMiddleware({
      ...allowed,
      post: { ...allowed.post, read: false },
    })(req, res, () => {})
    await permix.checkMiddleware('post.read')(req, res, createMockNext())

    expect(res.setHeader).not.toHaveBeenCalled()
    expect(res.end).toHaveBeenCalledWith()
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

describe('error handling', () => {
  const denied = {
    post: { create: false, read: false, update: false },
    user: { delete: false },
  }

  it('should not pass next to the setup callback', async () => {
    const permix = createPermix<PermissionsDefinition>()
    const next = createMockNext()

    await permix.setupMiddleware((context) => {
      // @ts-expect-error setup callbacks do not receive `next`
      expect(context.next).toBeUndefined()
      return denied
    })(createMockRequest(), createMockResponse(), next)

    expect(next).toHaveBeenCalledOnce()
    expect(next).toHaveBeenCalledWith()
  })

  it.each([
    [
      'throws',
      () => {
        throw new Error('boom')
      },
    ],
    ['rejects', () => Promise.reject(new Error('boom'))],
  ])('should pass a setup callback that %s to next(err)', async (_, cb) => {
    const permix = createPermix<PermissionsDefinition>()
    const next = createMockNext()

    await expect(
      permix.setupMiddleware(cb)(
        createMockRequest(),
        createMockResponse(),
        next
      )
    ).resolves.toBeUndefined()

    expect(next).toHaveBeenCalledOnce()
    expect(next).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'boom' })
    )
  })

  it('should pass a throwing rule to next(err)', async () => {
    const permix = createPermix<PostWithData>()
    const req = createMockRequest()
    const res = createMockResponse()

    await permix.setupMiddleware({
      post: {
        create: () => {
          throw new Error('rule failed')
        },
      },
    })(req, res, () => {})

    const next = createMockNext()
    await expect(
      permix.checkMiddleware('post.create', { id: '1', authorId: '1' })(
        req,
        res,
        next
      )
    ).resolves.toBeUndefined()

    expect(next).toHaveBeenCalledOnce()
    expect(next).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'rule failed' })
    )
  })

  it.each([
    [
      'throws',
      () => {
        throw new Error('forbidden failed')
      },
    ],
    ['rejects', () => Promise.reject(new Error('forbidden failed'))],
  ])('should pass an onForbidden that %s to next(err)', async (_, cb) => {
    const permix = createPermix<PermissionsDefinition>({ onForbidden: cb })
    const req = createMockRequest()
    const res = createMockResponse()

    await permix.setupMiddleware(denied)(req, res, () => {})

    const next = createMockNext()
    await expect(
      permix.checkMiddleware('post.read')(req, res, next)
    ).resolves.toBeUndefined()

    expect(next).toHaveBeenCalledOnce()
    expect(next).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'forbidden failed' })
    )
    expect(res.end).not.toHaveBeenCalled()
  })

  it('should call next once when onForbidden calls next(err) and then throws', async () => {
    const permix = createPermix<PermissionsDefinition>({
      onForbidden: ({ next }) => {
        next(new Error('forwarded'))
        throw new Error('after next')
      },
    })
    const req = createMockRequest()
    const res = createMockResponse()

    await permix.setupMiddleware(denied)(req, res, () => {})

    const next = createMockNext()
    await expect(
      permix.checkMiddleware('post.read')(req, res, next)
    ).rejects.toThrow('after next')

    expect(next).toHaveBeenCalledOnce()
    expect(next).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'forwarded' })
    )
  })

  it('should wrap a falsy value thrown by a rule in an Error for next', async () => {
    const permix = createPermix<PostWithData>()
    const req = createMockRequest()
    const res = createMockResponse()

    await permix.setupMiddleware({
      post: {
        create: () => {
          // oxlint-disable-next-line no-throw-literal -- the case under test
          throw undefined
        },
      },
    })(req, res, () => {})

    const next = createMockNext()
    await permix.checkMiddleware('post.create', { id: '1', authorId: '1' })(
      req,
      res,
      next
    )

    expect(next).toHaveBeenCalledOnce()
    const [error] = next.mock.calls[0]
    expect(error).toBeInstanceOf(PermixError)
    expect(error).toHaveProperty('cause', undefined)
  })

  it('should wrap a falsy value thrown by the setup callback in an Error for next', async () => {
    const permix = createPermix<PermissionsDefinition>()
    const next = createMockNext()
    const failure = new Error('kept')

    await permix.setupMiddleware(() => {
      // oxlint-disable-next-line no-throw-literal -- the case under test
      throw null
    })(createMockRequest(), createMockResponse(), next)
    await permix.setupMiddleware(() => {
      throw failure
    })(createMockRequest(), createMockResponse(), next)

    expect(next).toHaveBeenCalledTimes(2)
    expect(next.mock.calls[0][0]).toBeInstanceOf(PermixError)
    expect(next.mock.calls[0][0]).toHaveProperty('cause', null)
    // Error objects are forwarded unchanged.
    expect(next.mock.calls[1][0]).toBe(failure)
  })

  it('should wait for a next(err) that onForbidden does not return', async () => {
    const events: string[] = []
    const permix = createPermix<PermissionsDefinition>({
      onForbidden: ({ next }) => {
        void next(new Error('forwarded'))
      },
    })
    const req = createMockRequest()
    const res = createMockResponse()

    await permix.setupMiddleware(denied)(req, res, () => {})

    const next = vi.fn(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5))
      events.push('error handler done')
    })
    await permix.checkMiddleware('post.read')(req, res, next)
    events.push('middleware done')

    expect(next).toHaveBeenCalledOnce()
    expect(events).toStrictEqual(['error handler done', 'middleware done'])
    expect(res.end).not.toHaveBeenCalled()
  })

  it('should surface a rejection of a next(err) that onForbidden does not return', async () => {
    const permix = createPermix<PermissionsDefinition>({
      onForbidden: ({ next }) => {
        void next(new Error('forwarded'))
      },
    })
    const req = createMockRequest()
    const res = createMockResponse()

    await permix.setupMiddleware(denied)(req, res, () => {})

    const next = vi.fn(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5))
      throw new Error('error handler failed')
    })
    await expect(
      permix.checkMiddleware('post.read')(req, res, next)
    ).rejects.toThrow('error handler failed')
    expect(next).toHaveBeenCalledOnce()
  })

  it('should not re-forward errors thrown by next itself', async () => {
    const permix = createPermix<PermissionsDefinition>()
    const req = createMockRequest()
    const res = createMockResponse()
    const downstream = vi.fn(async (error?: unknown) => {
      if (!error) {
        throw new Error('downstream')
      }
    })

    await expect(
      permix.setupMiddleware({
        post: { create: true, read: true, update: true },
        user: { delete: true },
      })(req, res, downstream)
    ).rejects.toThrow('downstream')
    expect(downstream).toHaveBeenCalledOnce()

    downstream.mockClear()
    await expect(
      permix.checkMiddleware('post.read')(req, res, downstream)
    ).rejects.toThrow('downstream')
    expect(downstream).toHaveBeenCalledOnce()
  })
})
