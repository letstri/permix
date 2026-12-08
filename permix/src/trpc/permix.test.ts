import { initTRPC, TRPCError } from '@trpc/server'
import { describe, expect, expectTypeOf, it } from 'vitest'
import { z } from 'zod'

import type { ValidateDefinition } from '../core'
import type { TrpcPermix } from './permix'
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

describe(createPermix, () => {
  const t = initTRPC.context<Context>().create()

  const permix = createPermix<Def>().contextKey('someCustomName')

  it('should throw ts error', () => {
    // @ts-expect-error invalid permission path
    permix.checkMiddleware('post.delete')
  })

  it('should check with ctx', async () => {
    const router = t.router({
      createPost: t.procedure
        .use(({ next }) =>
          next({
            ctx: permix.setupContext({
              post: { create: true, read: true, update: true },
              user: { delete: true },
            }),
          })
        )
        .use(permix.checkMiddleware('post.create'))
        .query(({ ctx }) => ({
          success: ctx.someCustomName.check('post.create'),
        })),
    })

    const result = await t
      .createCallerFactory(router)({ user: { id: '1' } })
      .createPost()
    expect(result).toStrictEqual({ success: true })
  })

  it('should throw if called without setup', async () => {
    const router = t.router({
      createPost: t.procedure
        // @ts-expect-error ctx.someCustomName does not exist
        .use(permix.checkMiddleware('post.create'))
        .query(() => ({ success: true })),
    })

    await expect(
      t
        .createCallerFactory(router)({ user: { id: '1' } })
        .createPost()
    ).rejects.toThrow()
  })

  it('should allow access when permission is defined', async () => {
    const protectedProcedure = t.procedure.use(({ next }) =>
      next({
        ctx: permix.setupContext({
          post: { create: true, read: true, update: true },
          user: { delete: true },
        }),
      })
    )

    const router = t.router({
      createPost: protectedProcedure
        .use(permix.checkMiddleware('post.create'))
        .query(({ ctx }) => {
          ctx.someCustomName.check('post.update')
          return { success: true }
        }),
    })

    const result = await t
      .createCallerFactory(router)({ user: { id: '1' } })
      .createPost()
    expect(result).toStrictEqual({ success: true })
  })

  it('should allow access by context', async () => {
    const protectedProcedure = t.procedure.use(({ ctx, next }) =>
      next({
        ctx: permix.setupContext({
          post: {
            create: ctx.user.id === '1',
            read: ctx.user.id === '1',
            update: ctx.user.id === '1',
          },
          user: {
            delete: ctx.user.id === '1',
          },
        }),
      })
    )

    const router = t.router({
      createPost: protectedProcedure
        .use(permix.checkMiddleware('post.create'))
        .query(() => ({ success: true })),
    })

    const result = await t
      .createCallerFactory(router)({ user: { id: '1' } })
      .createPost()
    expect(result).toStrictEqual({ success: true })

    await expect(
      t
        .createCallerFactory(router)({ user: { id: '2' } })
        .createPost()
    ).rejects.toThrow()
  })

  it('should deny access when permission is not granted', async () => {
    const protectedProcedure = t.procedure.use(({ next }) =>
      next({
        ctx: permix.setupContext({
          post: { create: false, read: false, update: false },
          user: { delete: false },
        }),
      })
    )

    const router = t.router({
      createPost: protectedProcedure
        .use(permix.checkMiddleware('post.create'))
        .query(() => ({ success: true })),
    })

    await expect(
      t
        .createCallerFactory(router)({ user: { id: '1' } })
        .createPost()
    ).rejects.toThrow()
  })

  it('should work with custom onForbidden that throws', async () => {
    const permix = createPermix<Def>({
      onForbidden: ({ path }) => {
        throw new TRPCError({
          code: 'FORBIDDEN',
          message: `No access to ${path}`,
        })
      },
    }).contextKey('someCustomName')

    const protectedProcedure = t.procedure.use(({ next }) =>
      next({
        ctx: permix.setupContext({
          post: { create: false, read: false, update: false },
          user: { delete: false },
        }),
      })
    )

    const router = t.router({
      createPost: protectedProcedure
        .use(permix.checkMiddleware('post.create'))
        .query(() => ({ success: true })),
    })

    await expect(
      t
        .createCallerFactory(router)({ user: { id: '1' } })
        .createPost()
    ).rejects.toThrow('No access to post.create')
  })

  it('should work with onForbidden that allows through via next()', async () => {
    const permix = createPermix<Def>({
      onForbidden: ({ next }) => next(),
    }).contextKey('someCustomName')

    const protectedProcedure = t.procedure.use(({ next }) =>
      next({
        ctx: permix.setupContext({
          post: { create: false, read: false, update: false },
          user: { delete: false },
        }),
      })
    )

    const router = t.router({
      createPost: protectedProcedure
        .use(permix.checkMiddleware('post.create'))
        .query(() => ({ success: true })),
    })

    const result = await t
      .createCallerFactory(router)({ user: { id: '1' } })
      .createPost()
    expect(result).toStrictEqual({ success: true })
  })

  it('should chain multiple permissions', async () => {
    const protectedProcedure = t.procedure.use(({ next }) =>
      next({
        ctx: permix.setupContext({
          post: { create: true, read: true, update: true },
          user: { delete: true },
        }),
      })
    )

    const router = t.router({
      createAndReadPost: protectedProcedure
        .use(permix.checkMiddleware((c) => c('post.create') && c('post.read')))
        .query(() => ({ success: true })),
    })

    const result = await t
      .createCallerFactory(router)({ user: { id: '1' } })
      .createAndReadPost()
    expect(result).toStrictEqual({ success: true })
  })

  it('should save types for context and input', async () => {
    const protectedProcedure = t.procedure.use(({ next }) =>
      next({
        ctx: permix.setupContext({
          post: { create: true, read: true, update: true },
          user: { delete: true },
        }),
      })
    )

    const router = t.router({
      createAndReadPost: protectedProcedure
        .use(permix.checkMiddleware('post.read'))
        .input(
          z.object({
            userId: z.string(),
          })
        )
        .query(({ ctx, input }) => ({
          // @ts-expect-error user.id is string
          userId: ctx.user.id * 1,
          // @ts-expect-error userId is string
          inputUserId: input.userId * 1,
        })),
    })

    const result = await t
      .createCallerFactory(router)({ user: { id: '1' } })
      .createAndReadPost({ userId: '1' })

    expect(result).toStrictEqual({
      userId: 1,
      inputUserId: 1,
    })
  })

  it('should work with template', async () => {
    const template = permix.template({
      post: { create: true, read: true, update: true },
      user: { delete: true },
    })

    const protectedProcedure = t.procedure.use(({ next }) =>
      next({ ctx: permix.setupContext(template()) })
    )

    const router = t.router({
      createPost: protectedProcedure
        .use(permix.checkMiddleware('post.create'))
        .query(({ ctx }) => ({
          success: ctx.someCustomName.check('post.create'),
        })),
    })

    const result = await t
      .createCallerFactory(router)({ user: { id: '1' } })
      .createPost()
    expect(result).toStrictEqual({ success: true })
  })

  it('should dehydrate permissions', async () => {
    const template = permix.template({
      post: { create: true, read: false, update: true },
      user: { delete: false },
    })

    const router = t.router({
      dehydrate: t.procedure
        .use(({ next }) => next({ ctx: permix.setupContext(template()) }))
        .query(({ ctx }) => ctx.someCustomName.dehydrate()),
    })

    const result = await t
      .createCallerFactory(router)({ user: { id: '1' } })
      .dehydrate()

    expect(result).toStrictEqual({
      post: { create: true, read: false, update: true },
      user: { delete: false },
    })
  })

  it('should work with default key', async () => {
    const permix = createPermix<Def>()

    const protectedProcedure = t.procedure.use(({ next }) =>
      next({
        ctx: permix.setupContext({
          post: { create: true, read: true, update: true },
          user: { delete: true },
        }),
      })
    )

    const router = t.router({
      createPost: protectedProcedure
        .use(permix.checkMiddleware('post.create'))
        .query(({ ctx }) => ({ success: ctx.permix.check('post.create') })),
    })

    const result = await t
      .createCallerFactory(router)({ user: { id: '1' } })
      .createPost()
    expect(result).toStrictEqual({ success: true })
  })

  it('should throw at runtime when using checkMiddleware from a different permix instance', async () => {
    const admin = createPermix<Def>().contextKey('admin')
    const guest = createPermix<Def>().contextKey('guest')

    const protectedProcedure = t.procedure.use(({ next }) =>
      next({
        ctx: admin.setupContext({
          post: { create: true, read: true, update: true },
          user: { delete: true },
        }),
      })
    )

    const router = t.router({
      createPost: protectedProcedure
        // @ts-expect-error ctx.guest does not exist
        .use(guest.checkMiddleware('post.create'))
        .query(() => ({ success: true })),
    })

    await expect(
      t
        .createCallerFactory(router)({ user: { id: '1' } })
        .createPost()
    ).rejects.toThrow()
  })
})

describe('onForbidden results', () => {
  const t = initTRPC.context<Context>().create()
  const denied = {
    post: { create: false, read: false, update: false },
    user: { delete: false },
  }

  function call(onForbidden: Parameters<typeof createPermix<Def>>[0]) {
    const permix = createPermix<Def>(onForbidden)
    let reached = false
    const router = t.router({
      createPost: t.procedure
        .use(({ next }) => next({ ctx: permix.setupContext(denied) }))
        .use(permix.checkMiddleware('post.create'))
        .query(() => {
          reached = true
          return { success: true }
        }),
    })
    return {
      result: t
        .createCallerFactory(router)({ user: { id: '1' } })
        .createPost(),
      reached: () => reached,
    }
  }

  it('should throw FORBIDDEN by default', async () => {
    const { result, reached } = call({})
    await expect(result).rejects.toMatchObject({ code: 'FORBIDDEN' })
    expect(reached()).toBe(false)
  })

  it('should fall back to FORBIDDEN when onForbidden returns a plain value', async () => {
    const { result, reached } = call({
      // @ts-expect-error only the result of `next()` is a valid return value
      onForbidden: () => ({ error: 'nope' }),
    })
    await expect(result).rejects.toMatchObject({ code: 'FORBIDDEN' })
    expect(reached()).toBe(false)
  })

  it('should let the request through when onForbidden returns next()', async () => {
    const { result, reached } = call({ onForbidden: ({ next }) => next() })
    await expect(result).resolves.toStrictEqual({ success: true })
    expect(reached()).toBe(true)
  })
})

describe('contextKey', () => {
  const t = initTRPC.context<Context>().create()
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
    expectTypeOf(a).toEqualTypeOf<TrpcPermix<Def, 'a'>>()
    expectTypeOf(b).toEqualTypeOf<TrpcPermix<Def, 'b'>>()
    expectTypeOf(a.setupContext(rules)).toEqualTypeOf<{
      a: ReturnType<typeof base.setupContext>['permix']
    }>()

    const router = t.router({
      viaA: t.procedure
        .use(({ next }) => next({ ctx: a.setupContext(rules) }))
        .use(a.checkMiddleware('post.create'))
        .query(({ ctx }) => ctx.a.check('post.create')),
      viaB: t.procedure
        .use(({ next }) => next({ ctx: b.setupContext(rules) }))
        .use(b.checkMiddleware('post.create'))
        .query(({ ctx }) => ctx.b.check('post.create')),
      viaBase: t.procedure
        .use(({ next }) => next({ ctx: base.setupContext(rules) }))
        .use(base.checkMiddleware('post.create'))
        .query(({ ctx }) => ctx.permix.check('post.create')),
    })

    const caller = t.createCallerFactory(router)({ user: { id: '1' } })
    await expect(caller.viaA()).resolves.toBe(true)
    await expect(caller.viaB()).resolves.toBe(true)
    await expect(caller.viaBase()).resolves.toBe(true)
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

    const router = t.router({
      run: t.procedure
        .use(({ next }) => next({ ctx: custom.setupContext(rules) }))
        .use(custom.checkMiddleware('post.read'))
        .query(() => true),
    })

    await t
      .createCallerFactory(router)({ user: { id: '1' } })
      .run()
    expect(customChecks).toStrictEqual(['post.read'])
    expect(baseChecks).toStrictEqual([])
  })

  it('should type a custom-key factory', () => {
    const custom: TrpcPermix<Def, 'custom'> =
      createPermix<Def>().contextKey('custom')

    t.procedure
      .use(({ next }) => next({ ctx: custom.setupContext(rules) }))
      .use(custom.checkMiddleware('post.read'))
      .query(({ ctx }) => {
        expectTypeOf(ctx.custom.check('post.read')).toEqualTypeOf<boolean>()
        // @ts-expect-error the instance is stored under `custom`
        return ctx.permix
      })
  })
})

describe('onForbidden params', () => {
  interface Meta {
    feature: string
  }

  const t = initTRPC.context<Context>().meta<Meta>().create()
  const denied = {
    post: { create: false, read: false, update: false },
    user: { delete: false },
  }

  it('should pass the procedure path, the permission path and typed options', async () => {
    let received: unknown
    const permix = createPermix<Def, Context & { guard: unknown }, Meta>({
      onForbidden: (params) => {
        expectTypeOf(params.ctx.user.id).toEqualTypeOf<string>()
        expectTypeOf(params.procedurePath).toEqualTypeOf<string>()
        expectTypeOf(params.input).toEqualTypeOf<unknown>()
        expectTypeOf(params.meta).toEqualTypeOf<Meta | undefined>()
        expectTypeOf(params.type).toEqualTypeOf<
          'query' | 'mutation' | 'subscription'
        >()
        expectTypeOf(params.signal).toEqualTypeOf<AbortSignal | undefined>()

        received = {
          path: params.path,
          data: params.data,
          procedurePath: params.procedurePath,
          type: params.type,
          input: params.input,
          meta: params.meta,
          userId: params.ctx.user.id,
          hasGuard: params.ctx.guard !== undefined,
        }
      },
    }).contextKey('guard')

    const router = t.router({
      posts: t.router({
        create: t.procedure
          .meta({ feature: 'posts' })
          .input(z.object({ title: z.string() }))
          .use(({ next }) => next({ ctx: permix.setupContext(denied) }))
          .use(permix.checkMiddleware('post.create'))
          .mutation(() => true),
      }),
    })

    await expect(
      t
        .createCallerFactory(router)({ user: { id: '1' } })
        .posts.create({ title: 'Hello' })
    ).rejects.toMatchObject({ code: 'FORBIDDEN' })

    expect(received).toStrictEqual({
      path: 'post.create',
      data: undefined,
      procedurePath: 'posts.create',
      type: 'mutation',
      input: { title: 'Hello' },
      meta: { feature: 'posts' },
      userId: '1',
      hasGuard: true,
    })
  })

  it('should require the typed Context on procedures that use checkMiddleware', () => {
    const permix = createPermix<Def, Context>({
      onForbidden: ({ ctx }) => {
        throw new TRPCError({ code: 'FORBIDDEN', message: ctx.user.id })
      },
    })

    initTRPC
      .context<{ tenant: string }>()
      .create()
      .procedure.use(({ next }) => next({ ctx: permix.setupContext(denied) }))
      // @ts-expect-error the procedure context has no `user`
      .use(permix.checkMiddleware('post.create'))

    t.procedure
      .use(({ next }) => next({ ctx: permix.setupContext(denied) }))
      .use(permix.checkMiddleware('post.create'))
  })

  it('should type next() and reject async non-next results', () => {
    createPermix<Def>({
      onForbidden: async ({ next }) => {
        const result = await next()
        expectTypeOf(result.ok).toEqualTypeOf<boolean>()
        return result
      },
    })
    createPermix<Def>({
      // @ts-expect-error only the result of `next()` is a valid return value
      onForbidden: async () => 'nope',
    })
  })
})
