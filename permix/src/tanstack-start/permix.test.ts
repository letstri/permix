import { createServerFn, createStart } from '@tanstack/react-start'
import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest'

import type { ValidateDefinition } from '../core'
import {
  createPermix as createCorePermix,
  PermixError,
  PermixForbiddenError,
  PermixNotFoundError,
} from '../core'
import { createPermix } from './permix'

const server = vi.hoisted(() => ({
  url: 'http://localhost/',
  setResponseStatus: vi.fn(),
}))

vi.mock('@tanstack/react-start/server', () => ({
  getRequest: () => new Request(server.url),
  setResponseStatus: server.setResponseStatus,
}))

type PermissionsDefinition = ValidateDefinition<{
  post: ['create', 'read']
}>

type PostWithData = ValidateDefinition<{
  post: [{ name: 'edit'; type: { authorId: string } }]
}>

/**
 * TanStack Start middleware created by `createMiddleware()` stores its handlers
 * on `.options`. Outside the framework runtime there is no server to execute
 * the chain, so we invoke the stored `server` handler directly with a fake
 * `next` to assert the behavior in isolation.
 */
function runServer(
  middleware: { options: { server?: (opts: any) => any } },
  opts: Record<string, unknown> = {}
) {
  let received: { context: Record<string | symbol, unknown> } = { context: {} }
  const next = vi.fn(
    async (arg?: { context?: Record<string | symbol, unknown> }) => {
      received = { context: { ...(opts.context as object), ...arg?.context } }
      return received
    }
  )

  const result = middleware.options.server!({ next, ...opts })

  return {
    result,
    next,
    get received() {
      return received
    },
  }
}

describe('tanstack-start createPermix', () => {
  it('sets up rules from an object and exposes the instance on context', async () => {
    const permix = createPermix<PermissionsDefinition>()

    const middleware = permix.setupMiddleware({
      post: {
        create: true,
        read: false,
      },
    })

    const run = runServer(middleware, {
      request: new Request('http://localhost'),
    })
    await run.result

    const instance = permix.getOrThrow(run.received.context)

    expect(instance.check('post.create')).toBe(true)
    expect(instance.check('post.read')).toBe(false)
  })

  it('supports an async callback that receives the request', async () => {
    const permix = createPermix<PermissionsDefinition>()

    const callback = vi.fn(async ({ request }: { request: Request }) => ({
      post: {
        create: new URL(request.url).searchParams.get('admin') === '1',
        read: true,
      },
    }))

    const middleware = permix.setupMiddleware(callback)

    const run = runServer(middleware, {
      request: new Request('http://localhost/?admin=1'),
    })
    await run.result

    expect(callback).toHaveBeenCalledOnce()
    expect(permix.getOrThrow(run.received.context).check('post.create')).toBe(
      true
    )
  })

  it('isolates instances between requests', async () => {
    const permix = createPermix<PermissionsDefinition>()

    const middleware = permix.setupMiddleware(({ request }) => ({
      post: { create: new URL(request.url).pathname === '/admin', read: true },
    }))

    const a = runServer(middleware, {
      request: new Request('http://localhost/admin'),
    })
    const b = runServer(middleware, {
      request: new Request('http://localhost/guest'),
    })
    await Promise.all([a.result, b.result])

    const instanceA = permix.getOrThrow(a.received.context)
    const instanceB = permix.getOrThrow(b.received.context)

    expect(instanceA).not.toBe(instanceB)
    expect(instanceA.check('post.create')).toBe(true)
    expect(instanceB.check('post.create')).toBe(false)
  })

  it('uses a string as the default context key', async () => {
    const permix = createPermix<PermissionsDefinition>()

    expect(permix.key).toBe('__permix')

    const middleware = permix.setupMiddleware({
      post: { create: true, read: true },
    })
    const run = runServer(middleware, {
      request: new Request('http://localhost'),
    })
    await run.result

    expect(run.received.context[permix.key]).toBeDefined()
  })

  it('stores the instance under a custom context key via contextKey()', async () => {
    const permix =
      createPermix<PermissionsDefinition>().contextKey('permissions')

    expect(permix.key).toBe('permissions')

    const middleware = permix.setupMiddleware({
      post: { create: true, read: true },
    })
    const run = runServer(middleware, {
      request: new Request('http://localhost'),
    })
    await run.result

    expect(run.received.context.permissions).toBeDefined()
    expect(permix.getOrThrow(run.received.context).check('post.create')).toBe(
      true
    )
  })

  it('returns an independent factory from contextKey()', async () => {
    const base = createPermix<PermissionsDefinition>()
    const custom = base.contextKey('permissions')
    const other = base.contextKey('other')
    const baseCheck = vi.fn()
    const customCheck = vi.fn()
    base.hook('check', baseCheck)
    custom.hook('check', customCheck)

    expect(base.key).toBe('__permix')
    expect(custom.key).toBe('permissions')
    expect(other.key).toBe('other')

    const run = runServer(
      custom.setupMiddleware({ post: { create: true, read: true } }),
      { request: new Request('http://localhost') }
    )
    await run.result

    expect(run.received.context.permissions).toBeDefined()
    expect(run.received.context.__permix).toBeUndefined()
    expect(base.get(run.received.context)).toBeNull()

    custom.getOrThrow(run.received.context).check('post.create')
    expect(customCheck).toHaveBeenCalledOnce()
    expect(baseCheck).not.toHaveBeenCalled()
  })

  describe('createSetupHandler', () => {
    it('returns a handler usable inside an app-owned server boundary', async () => {
      const permix = createPermix<PermissionsDefinition>()

      const handler = permix.createSetupHandler(async ({ request }) => ({
        post: {
          create: new URL(request.url).searchParams.get('admin') === '1',
          read: true,
        },
      }))

      let received: Record<string | symbol, unknown> = {}
      await handler({
        request: new Request('http://localhost/?admin=1'),
        next: async (arg) => {
          received = arg.context
          return arg
        },
      })

      expect(permix.getOrThrow(received).check('post.create')).toBe(true)
    })

    it('accepts a plain rules object', async () => {
      const permix = createPermix<PermissionsDefinition>()
      const handler = permix.createSetupHandler({
        post: { create: true, read: false },
      })

      let received: Record<string | symbol, unknown> = {}
      await handler({
        request: new Request('http://localhost'),
        next: async (arg) => {
          received = arg.context
          return arg
        },
      })

      const instance = permix.getOrThrow(received)
      expect(instance.check('post.create')).toBe(true)
      expect(instance.check('post.read')).toBe(false)
    })

    it('fires factory-level check hooks like setupMiddleware does', async () => {
      const permix = createPermix<PermissionsDefinition>()
      const onCheck = vi.fn()
      permix.hook('check', onCheck)

      const handler = permix.createSetupHandler({
        post: { create: true, read: true },
      })

      let received: Record<string | symbol, unknown> = {}
      await handler({
        request: new Request('http://localhost'),
        next: async (arg) => {
          received = arg.context
          return arg
        },
      })

      permix.getOrThrow(received).check('post.create')

      expect(onCheck).toHaveBeenCalledWith({
        path: 'post.create',
        data: undefined,
      })
    })
  })

  describe('get / getOrThrow', () => {
    it('returns the instance from context', () => {
      const permix = createPermix<PermissionsDefinition>()
      const context = { [permix.key]: createInstance() }

      expect(permix.get(context)!.check('post.create')).toBe(true)
      expect(permix.getOrThrow(context).check('post.create')).toBe(true)
    })

    it('get returns null when the instance is missing', () => {
      const permix = createPermix<PermissionsDefinition>()

      expect(permix.get({})).toBeNull()
      expect(permix.get(null)).toBeNull()
    })

    it('getOrThrow throws PermixNotFoundError when the instance is missing', () => {
      const permix = createPermix<PermissionsDefinition>()

      expect(() => permix.getOrThrow({})).toThrow(PermixNotFoundError)
      expect(() => permix.getOrThrow(null)).toThrow(PermixNotFoundError)
    })
  })

  describe('dehydrate', () => {
    it('serializes the request-scoped state', () => {
      const permix = createPermix<PermissionsDefinition>()
      const context = {
        [permix.key]: createInstance({ create: true, read: false }),
      }

      expect(permix.dehydrate(context)).toStrictEqual({
        post: { create: true, read: false },
      })
    })

    it('throws when no instance was set up', () => {
      const permix = createPermix<PermissionsDefinition>()

      expect(() => permix.dehydrate({})).toThrow(PermixNotFoundError)
    })
  })

  describe('checkMiddleware', () => {
    it('calls next when the check passes', async () => {
      const permix = createPermix<PermissionsDefinition>()

      const middleware = permix.checkMiddleware('post.create')
      const run = runServer(middleware, {
        context: { [permix.key]: createInstance({ create: true }) },
      })
      await run.result

      expect(run.next).toHaveBeenCalledOnce()
    })

    it('throws by default when the check fails', async () => {
      const permix = createPermix<PermissionsDefinition>()

      const middleware = permix.checkMiddleware('post.create')

      await expect(
        runServer(middleware, {
          context: { [permix.key]: createInstance({ create: false }) },
        }).result
      ).rejects.toThrow(PermixError)
    })

    it('throws a 403 error so TanStack Start answers 403', async () => {
      const permix = createPermix<PermissionsDefinition>()

      await expect(
        runServer(permix.checkMiddleware('post.create'), {
          context: { [permix.key]: createInstance({ create: false }) },
        }).result
      ).rejects.toMatchObject({ name: 'PermixForbiddenError', status: 403 })
    })

    describe('response status', () => {
      const serverFnMeta = { id: 'abc123', name: 'createPost', filename: '' }

      afterEach(() => {
        server.url = 'http://localhost/'
        server.setResponseStatus.mockClear()
      })

      it('sets 403 on the HTTP call of the denied server function', async () => {
        const permix = createPermix<PermissionsDefinition>()
        server.url = 'http://localhost/_serverFn/abc123'

        await expect(
          runServer(permix.checkMiddleware('post.create'), {
            context: { [permix.key]: createInstance({ create: false }) },
            serverFnMeta,
          }).result
        ).rejects.toThrow(PermixForbiddenError)
        expect(server.setResponseStatus).toHaveBeenCalledExactlyOnceWith(403)
      })

      it('leaves the status of a page that called the server function during SSR', async () => {
        const permix = createPermix<PermissionsDefinition>()
        server.url = 'http://localhost/posts/new'

        await expect(
          runServer(permix.checkMiddleware('post.create'), {
            context: { [permix.key]: createInstance({ create: false }) },
            serverFnMeta,
          }).result
        ).rejects.toThrow(PermixForbiddenError)
        expect(server.setResponseStatus).not.toHaveBeenCalled()
      })

      it('leaves the status when the check passes or onForbidden throws its own error', async () => {
        server.url = 'http://localhost/_serverFn/abc123'
        const allowed = createPermix<PermissionsDefinition>()
        await runServer(allowed.checkMiddleware('post.create'), {
          context: { [allowed.key]: createInstance({ create: true }) },
          serverFnMeta,
        }).result

        const custom = createPermix<PermissionsDefinition>({
          onForbidden: () => {
            throw new Error('custom')
          },
        })
        await expect(
          runServer(custom.checkMiddleware('post.create'), {
            context: { [custom.key]: createInstance({ create: false }) },
            serverFnMeta,
          }).result
        ).rejects.toThrow('custom')

        expect(server.setResponseStatus).not.toHaveBeenCalled()
      })
    })

    it('still throws when a custom onForbidden returns nothing', async () => {
      const permix = createPermix<PermissionsDefinition>({
        onForbidden: (() => undefined) as never,
      })
      const run = runServer(permix.checkMiddleware('post.create'), {
        context: { [permix.key]: createInstance({ create: false }) },
      })

      await expect(run.result).rejects.toMatchObject({ status: 403 })
      expect(run.next).not.toHaveBeenCalled()
    })

    it('calls a custom onForbidden handler', async () => {
      const onForbidden = vi.fn(({ next }: { next: (...args: any[]) => any }) =>
        next()
      )
      const permix = createPermix<PermissionsDefinition>({ onForbidden })

      const middleware = permix.checkMiddleware('post.create')
      const run = runServer(middleware, {
        context: { [permix.key]: createInstance({ create: false }) },
      })
      await run.result

      expect(onForbidden).toHaveBeenCalledWith({
        next: run.next,
        path: 'post.create',
        data: undefined,
      })
      expect(run.next).toHaveBeenCalledOnce()
    })

    it('is typed as a function middleware', () => {
      const permix = createPermix<PermissionsDefinition>()
      const middleware = permix.checkMiddleware('post.create')

      expect(middleware.options.server).toBeTypeOf('function')
      // The guard is already built: `.server()` is not exposed.
      expectTypeOf(middleware).not.toHaveProperty('server')

      // Type-only: these run TanStack Start's own constraints.
      const typecheck = () => {
        createStart(() => ({ functionMiddleware: [middleware] }))
        createServerFn({ method: 'POST' })
          .middleware([permix.checkMiddleware('post.read'), middleware])
          .handler(() => ({ ok: true }))
      }
      expect(typecheck).toBeTypeOf('function')
    })

    it('throws PermixNotFoundError when setup did not run', async () => {
      const permix = createPermix<PermissionsDefinition>()

      const middleware = permix.checkMiddleware('post.create')

      await expect(
        runServer(middleware, { context: {} }).result
      ).rejects.toThrow(PermixNotFoundError)
    })
  })

  describe('template', () => {
    it('creates reusable templates', () => {
      const permix = createPermix<PermissionsDefinition>()

      const adminTemplate = permix.template({
        post: { create: true, read: true },
      })

      expect(adminTemplate()).toStrictEqual({
        post: { create: true, read: true },
      })
    })

    it('supports parameterized templates', () => {
      const permix = createPermix<PostWithData>()

      const template = permix.template((userId: string) => ({
        post: {
          edit: (post: { authorId: string } | undefined) =>
            post?.authorId === userId,
        },
      }))

      const rules = template('user-1')
      const editFn = rules.post.edit as (
        post: { authorId: string } | undefined
      ) => boolean

      expect(editFn({ authorId: 'user-1' })).toBe(true)
      expect(editFn({ authorId: 'user-2' })).toBe(false)
    })
  })
})

function createInstance(
  post: { create?: boolean; read?: boolean } = { create: true }
) {
  const permix = createCorePermix<PermissionsDefinition>()
  permix.setup({ post: { create: false, read: false, ...post } })
  return permix
}
