import { ORPCError, os } from '@orpc/server'
import { RPCHandler } from '@orpc/server/fetch'
import { describe, expect, expectTypeOf, it } from 'vitest'
import { z } from 'zod'

import type { ValidateDefinition } from '../core'
import type { OrpcPermix } from './permix'
import { createPermix } from './permix'

interface Context {
  user: {
    id: string
  }
}

type Def = ValidateDefinition<{
  post: ['create', 'read', 'update']
  user: ['delete']
}>

function createRequest(path: string, body: any = {}) {
  return new Request(path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  })
}

describe(createPermix, () => {
  const orpcPermix = os.$context<Context>()

  const permix = createPermix<Def>().contextKey('someCustomName')

  it('should throw ts error', () => {
    // @ts-expect-error invalid permission path
    permix.checkMiddleware('post.delete')
  })

  it('should check with ctx', async () => {
    const router = orpcPermix.router({
      createPost: orpcPermix
        .use(({ next }) =>
          next({
            context: permix.setupContext({
              post: { create: true, read: true, update: true },
              user: { delete: true },
            }),
          })
        )
        .use(permix.checkMiddleware('post.create'))
        .handler(({ context }) => ({
          success: context.someCustomName.check('post.create'),
        })),
    })

    const result = await new RPCHandler(router).handle(
      createRequest('/createPost'),
      {
        context: { user: { id: '1' } },
      }
    )
    expect(result.response?.status).toStrictEqual(200)
    await expect(result.response?.json()).resolves.toStrictEqual({
      json: { success: true },
    })
  })

  it('should throw if called without setup', async () => {
    const router = orpcPermix.router({
      // @ts-expect-error context.someCustomName does not exist
      createPost: orpcPermix
        // @ts-expect-error context.someCustomName does not exist
        .use(permix.checkMiddleware('post.create'))
        .handler(() => ({ success: true })),
    })

    const handler = new RPCHandler(router)
    const result = await handler.handle(createRequest('/createPost'), {
      context: { user: { id: '1' } },
    })

    expect(result.response?.status).toStrictEqual(500)
  })

  it('should allow access when permission is defined', async () => {
    const protectedMiddleware = orpcPermix.use(({ next }) =>
      next({
        context: permix.setupContext({
          post: { create: true, read: true, update: true },
          user: { delete: true },
        }),
      })
    )

    const router = orpcPermix.router({
      createPost: protectedMiddleware
        .use(permix.checkMiddleware('post.create'))
        .handler(({ context }) => {
          context.someCustomName.check('post.update')
          return { success: true }
        }),
    })

    const handler = new RPCHandler(router)
    const result = await handler.handle(createRequest('/createPost'), {
      context: { user: { id: '1' } },
    })

    expect(result.response?.status).toStrictEqual(200)
    await expect(result.response?.json()).resolves.toStrictEqual({
      json: { success: true },
    })
  })

  it('should allow access by context', async () => {
    const protectedMiddleware = orpcPermix.use(({ context, next }) =>
      next({
        context: permix.setupContext({
          post: {
            create: context.user.id === '1',
            read: context.user.id === '1',
            update: context.user.id === '1',
          },
          user: {
            delete: context.user.id === '1',
          },
        }),
      })
    )

    const router = orpcPermix.router({
      createPost: protectedMiddleware
        .use(permix.checkMiddleware('post.create'))
        .handler(() => ({ success: true })),
    })

    const handler = new RPCHandler(router)
    const result = await handler.handle(createRequest('/createPost'), {
      context: { user: { id: '1' } },
    })

    expect(result.response?.status).toStrictEqual(200)
    await expect(result.response?.json()).resolves.toStrictEqual({
      json: { success: true },
    })

    const result2 = await handler.handle(createRequest('/createPost'), {
      context: { user: { id: '2' } },
    })

    expect(result2.response?.status).toStrictEqual(403)
  })

  it('should deny access when permission is not granted', async () => {
    const protectedMiddleware = orpcPermix.use(({ next }) =>
      next({
        context: permix.setupContext({
          post: { create: false, read: false, update: false },
          user: { delete: false },
        }),
      })
    )

    const router = orpcPermix.router({
      createPost: protectedMiddleware
        .use(permix.checkMiddleware('post.create'))
        .handler(() => ({ success: true })),
    })

    const handler = new RPCHandler(router)
    const result = await handler.handle(createRequest('/createPost'), {
      context: { user: { id: '1' } },
    })

    expect(result.response?.status).toStrictEqual(403)
  })

  it('should work with custom onForbidden that throws', async () => {
    const permix = createPermix<Def>({
      onForbidden: ({ path }) => {
        throw new ORPCError('FORBIDDEN', {
          message: `No access to ${path}`,
        })
      },
    })

    const protectedMiddleware = orpcPermix.use(({ next }) =>
      next({
        context: permix.setupContext({
          post: { create: false, read: false, update: false },
          user: { delete: false },
        }),
      })
    )

    const router = orpcPermix.router({
      createPost: protectedMiddleware
        .use(permix.checkMiddleware('post.create'))
        .handler(() => ({ success: true })),
    })

    const handler = new RPCHandler(router)
    const result = await handler.handle(createRequest('/createPost'), {
      context: { user: { id: '1' } },
    })

    expect(result.response?.status).toStrictEqual(403)
    await expect(result.response?.json()).resolves.toStrictEqual({
      json: {
        code: 'FORBIDDEN',
        defined: false,
        message: 'No access to post.create',
        status: 403,
      },
    })
  })

  it('should work with onForbidden that allows through via next()', async () => {
    const permix = createPermix<Def>({
      onForbidden: ({ next }) => next(),
    }).contextKey('someCustomName')

    const protectedMiddleware = orpcPermix.use(({ next }) =>
      next({
        context: permix.setupContext({
          post: { create: false, read: false, update: false },
          user: { delete: false },
        }),
      })
    )

    const router = orpcPermix.router({
      createPost: protectedMiddleware
        .use(permix.checkMiddleware('post.create'))
        .handler(() => ({ success: true })),
    })

    const handler = new RPCHandler(router)
    const result = await handler.handle(createRequest('/createPost'), {
      context: { user: { id: '1' } },
    })

    expect(result.response?.status).toStrictEqual(200)
    await expect(result.response?.json()).resolves.toStrictEqual({
      json: { success: true },
    })
  })

  it('should chain multiple permissions', async () => {
    const protectedMiddleware = orpcPermix.use(({ next }) =>
      next({
        context: permix.setupContext({
          post: { create: true, read: true, update: true },
          user: { delete: true },
        }),
      })
    )

    const router = orpcPermix.router({
      createAndReadPost: protectedMiddleware
        .use(permix.checkMiddleware((c) => c('post.create') && c('post.read')))
        .handler(() => ({ success: true })),
    })

    const handler = new RPCHandler(router)
    const result = await handler.handle(createRequest('/createAndReadPost'), {
      context: { user: { id: '1' } },
    })

    expect(result.response?.status).toStrictEqual(200)
    await expect(result.response?.json()).resolves.toStrictEqual({
      json: { success: true },
    })
  })

  it('should save types for context and input', async () => {
    const protectedMiddleware = orpcPermix.use(({ next }) =>
      next({
        context: permix.setupContext({
          post: { create: true, read: true, update: true },
          user: { delete: true },
        }),
      })
    )

    const router = orpcPermix.router({
      createAndReadPost: protectedMiddleware
        .use(permix.checkMiddleware('post.read'))
        .input(
          z.object({
            userId: z.string(),
          })
        )
        .handler(({ context, input }) => ({
          // @ts-expect-error user.id is string
          userId: context.user.id * 1,
          // @ts-expect-error userId is string
          inputUserId: input.userId * 1,
        })),
    })

    const handler = new RPCHandler(router)
    const result = await handler.handle(
      createRequest('/createAndReadPost', {
        json: { userId: '1' },
      }),
      {
        context: { user: { id: '1' } },
      }
    )

    await expect(result.response?.json()).resolves.toStrictEqual({
      json: {
        userId: 1,
        inputUserId: 1,
      },
    })
  })

  it('should work with template', async () => {
    const template = permix.template({
      post: { create: true, read: true, update: true },
      user: { delete: true },
    })

    const router = orpcPermix.router({
      createPost: orpcPermix
        .use(({ next }) => next({ context: permix.setupContext(template()) }))
        .use(permix.checkMiddleware('post.create'))
        .handler(({ context }) => ({
          success: context.someCustomName.check('post.create'),
        })),
    })

    const result = await new RPCHandler(router).handle(
      createRequest('/createPost'),
      {
        context: { user: { id: '1' } },
      }
    )
    expect(result.response?.status).toStrictEqual(200)
    await expect(result.response?.json()).resolves.toStrictEqual({
      json: { success: true },
    })
  })

  it('should dehydrate permissions', async () => {
    const template = permix.template({
      post: { create: true, read: false, update: true },
      user: { delete: false },
    })

    const p = permix.setupContext(template())
    const dehydrated = p.someCustomName.dehydrate()

    expect(dehydrated).toStrictEqual({
      post: { create: true, read: false, update: true },
      user: { delete: false },
    })
  })

  it('should work with default key', async () => {
    const permix = createPermix<Def>()

    const protectedMiddleware = orpcPermix.use(({ next }) =>
      next({
        context: permix.setupContext({
          post: { create: true, read: true, update: true },
          user: { delete: true },
        }),
      })
    )

    const router = orpcPermix.router({
      createPost: protectedMiddleware
        .use(permix.checkMiddleware('post.create'))
        .handler(({ context }) => ({
          success: context.permix.check('post.create'),
        })),
    })

    const result = await new RPCHandler(router).handle(
      createRequest('/createPost'),
      {
        context: { user: { id: '1' } },
      }
    )
    expect(result.response?.status).toStrictEqual(200)
    await expect(result.response?.json()).resolves.toStrictEqual({
      json: { success: true },
    })
  })

  it('should throw ts error when using checkMiddleware from a different permix instance', () => {
    const admin = createPermix<Def>().contextKey('admin')
    const guest = createPermix<Def>().contextKey('guest')

    const withAdmin = orpcPermix.use(({ next }) =>
      next({
        context: admin.setupContext({
          post: { create: true, read: true, update: true },
          user: { delete: true },
        }),
      })
    )

    // Using admin's checkMiddleware after admin's setupContext is fine
    withAdmin.use(admin.checkMiddleware('post.create'))

    // @ts-expect-error using guest's checkMiddleware without guest's setupContext
    withAdmin.use(guest.checkMiddleware('post.create'))
  })
})

describe('onForbidden results', () => {
  const orpcPermix = os.$context<Context>()
  const denied = {
    post: { create: false, read: false, update: false },
    user: { delete: false },
  }

  async function call(options: Parameters<typeof createPermix<Def>>[0]) {
    const permix = createPermix<Def>(options)
    let reached = false
    const router = orpcPermix.router({
      createPost: orpcPermix
        .use(({ next }) => next({ context: permix.setupContext(denied) }))
        .use(permix.checkMiddleware('post.create'))
        .handler(() => {
          reached = true
          return { success: true }
        }),
    })
    const { response } = await new RPCHandler(router).handle(
      createRequest('/createPost'),
      { context: { user: { id: '1' } } }
    )
    return { status: response?.status, reached }
  }

  it('should respond 403 by default', async () => {
    await expect(call({})).resolves.toStrictEqual({
      status: 403,
      reached: false,
    })
  })

  it('should fall back to 403 when onForbidden returns a plain value', async () => {
    await expect(
      call({
        // @ts-expect-error only the result of `next()` is a valid return value
        onForbidden: () => ({ blocked: true }),
      })
    ).resolves.toStrictEqual({ status: 403, reached: false })
  })

  it('should fall back to 403 when onForbidden returns undefined', async () => {
    await expect(call({ onForbidden: () => undefined })).resolves.toStrictEqual(
      { status: 403, reached: false }
    )
  })

  it('should let the request through when onForbidden returns next()', async () => {
    await expect(
      call({ onForbidden: ({ next }) => next() })
    ).resolves.toStrictEqual({ status: 200, reached: true })
  })
})

describe('contextKey', () => {
  const orpcPermix = os.$context<Context>()
  const rules = {
    post: { create: true, read: true, update: true },
    user: { delete: true },
  }

  it('should return independent factories', async () => {
    const base = createPermix<Def>()
    const a = base.contextKey('a')
    const b = base.contextKey('b')

    expect(base.key).toBe('permix')
    expect(a.key).toBe('a')
    expect(b.key).toBe('b')
    expectTypeOf(a).toEqualTypeOf<OrpcPermix<Def, 'a'>>()
    expectTypeOf(b).toEqualTypeOf<OrpcPermix<Def, 'b'>>()

    const router = orpcPermix.router({
      viaA: orpcPermix
        .use(({ next }) => next({ context: a.setupContext(rules) }))
        .use(a.checkMiddleware('post.create'))
        .handler(({ context }) => context.a.check('post.create')),
      viaB: orpcPermix
        .use(({ next }) => next({ context: b.setupContext(rules) }))
        .use(b.checkMiddleware('post.create'))
        .handler(({ context }) => context.b.check('post.create')),
      viaBase: orpcPermix
        .use(({ next }) => next({ context: base.setupContext(rules) }))
        .use(base.checkMiddleware('post.create'))
        .handler(({ context }) => context.permix.check('post.create')),
    })

    const handler = new RPCHandler(router)
    const bodies = await Promise.all(
      ['/viaA', '/viaB', '/viaBase'].map(async (path) => {
        const { response } = await handler.handle(createRequest(path), {
          context: { user: { id: '1' } },
        })
        return response?.json()
      })
    )
    expect(bodies).toStrictEqual([
      { json: true },
      { json: true },
      { json: true },
    ])
  })

  it('should not share hooks between derived factories', async () => {
    const base = createPermix<Def>()
    const custom = base.contextKey('custom')
    const baseChecks: unknown[] = []
    const customChecks: unknown[] = []
    base.hook('check', ({ path }) => {
      baseChecks.push(path)
    })
    custom.hook('check', ({ path }) => {
      customChecks.push(path)
    })

    const router = orpcPermix.router({
      run: orpcPermix
        .use(({ next }) => next({ context: custom.setupContext(rules) }))
        .use(custom.checkMiddleware('post.read'))
        .handler(() => true),
    })

    await new RPCHandler(router).handle(createRequest('/run'), {
      context: { user: { id: '1' } },
    })
    expect(customChecks).toStrictEqual(['post.read'])
    expect(baseChecks).toStrictEqual([])
  })

  it('should type a custom-key factory', () => {
    const custom: OrpcPermix<Def, 'custom'> =
      createPermix<Def>().contextKey('custom')

    orpcPermix
      .use(({ next }) => next({ context: custom.setupContext(rules) }))
      .use(custom.checkMiddleware('post.read'))
      .handler(({ context }) => {
        expectTypeOf(context.custom.check('post.read')).toEqualTypeOf<boolean>()
        // @ts-expect-error the instance is stored under `custom`
        return context.permix
      })
  })
})

describe('onForbidden params', () => {
  interface Meta {
    feature?: string
  }

  const orpcPermix = os.$context<Context>().$meta<Meta>({})
  const denied = {
    post: { create: false, read: false, update: false },
    user: { delete: false },
  }

  it('should pass the procedure path, the permission path and typed options', async () => {
    let received: unknown
    const permix = createPermix<Def, Context & { guard: unknown }, Meta>({
      onForbidden: (params) => {
        expectTypeOf(params.context.user.id).toEqualTypeOf<string>()
        expectTypeOf(params.procedurePath).toEqualTypeOf<readonly string[]>()
        expectTypeOf(params.input).toEqualTypeOf<unknown>()
        expectTypeOf(params.signal).toEqualTypeOf<AbortSignal | undefined>()
        expectTypeOf(params.procedure['~orpc'].meta).toEqualTypeOf<Meta>()

        received = {
          path: params.path,
          data: params.data,
          procedurePath: params.procedurePath,
          input: params.input,
          meta: params.procedure['~orpc'].meta,
          userId: params.context.user.id,
          hasGuard: params.context.guard !== undefined,
        }
      },
    }).contextKey('guard')

    const router = orpcPermix.router({
      posts: {
        create: orpcPermix
          .meta({ feature: 'posts' })
          .input(z.object({ title: z.string() }))
          .use(({ next }) => next({ context: permix.setupContext(denied) }))
          .use(permix.checkMiddleware('post.create'))
          .handler(() => true),
      },
    })

    const { response } = await new RPCHandler(router).handle(
      createRequest('/posts/create', { json: { title: 'Hello' } }),
      { context: { user: { id: '1' } } }
    )
    expect(response?.status).toBe(403)

    expect(received).toStrictEqual({
      path: 'post.create',
      data: undefined,
      procedurePath: ['posts', 'create'],
      input: { title: 'Hello' },
      meta: { feature: 'posts' },
      userId: '1',
      hasGuard: true,
    })
  })

  it('should require the typed Context on procedures that use checkMiddleware', () => {
    const permix = createPermix<Def, Context>({
      onForbidden: ({ context }) => {
        throw new ORPCError('FORBIDDEN', { message: context.user.id })
      },
    })
    os.$context<{ tenant: string }>()
      .use(({ next }) => next({ context: permix.setupContext(denied) }))
      // @ts-expect-error the procedure context has no `user`
      .use(permix.checkMiddleware('post.create'))

    orpcPermix
      .use(({ next }) => next({ context: permix.setupContext(denied) }))
      .use(permix.checkMiddleware('post.create'))
  })

  it('should type next() and reject async non-next results', () => {
    createPermix<Def>({
      onForbidden: async ({ next }) => {
        const result = await next()
        expectTypeOf(result.output).toEqualTypeOf<unknown>()
        return result
      },
    })
    createPermix<Def>({
      // @ts-expect-error only the result of `next()` is a valid return value
      onForbidden: async () => 'nope',
    })
  })
})
