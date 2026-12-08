/** @vitest-environment node */

import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { Permix } from '../../../core'
import { definePermix } from '../../define'

const mocks = vi.hoisted(() => ({
  resolveContext: vi.fn(),
}))

vi.mock('#permix/instances', async () => {
  const { definePermix } = await import('../../define')
  return {
    instances: {
      default: definePermix<
        { post: ['create', { name: 'update'; type: { authorId: string } }] },
        { userId: string | null }
      >(({ userId }) => ({
        post: {
          create: userId !== null,
          update: (post) => post?.authorId === userId,
        },
      })),
      flags: definePermix<{ beta: ['enabled'] }>({ beta: { enabled: true } }),
    },
  }
})

vi.mock('#permix/server', () => ({
  default: (event: any) => mocks.resolveContext(event),
}))

const {
  createPermixRequestState,
  definePermixContext,
  getPermix,
  getPermixContext,
  requirePermission,
} = await import('./utils')

function createEvent(userId: string | null) {
  return { context: {} as Record<string, any>, userId }
}

describe('permix/nuxt server utils', () => {
  beforeEach(() => {
    mocks.resolveContext.mockReset()
    mocks.resolveContext.mockImplementation(async (event: any) => ({
      userId: event.userId,
    }))
  })

  it('resolves the context once per request', async () => {
    const event = createEvent('alice')

    const [a, b] = await Promise.all([
      getPermixContext(event as any),
      getPermixContext(event as any),
    ])
    await getPermix(event as any)
    await getPermix(event as any, 'flags' as 'default')

    expect(a).toStrictEqual({ userId: 'alice' })
    expect(b).toBe(a)
    expect(mocks.resolveContext).toHaveBeenCalledOnce()
  })

  it('runs a synchronously throwing resolver once per request', async () => {
    const event = createEvent('alice')
    mocks.resolveContext.mockImplementation(() => {
      throw new Error('session store down')
    })

    await expect(getPermixContext(event as any)).rejects.toThrow(
      'session store down'
    )
    await expect(getPermixContext(event as any)).rejects.toThrow(
      'session store down'
    )
    expect(mocks.resolveContext).toHaveBeenCalledOnce()
  })

  it('memoizes one instance per name and request', async () => {
    const event = createEvent('alice')

    const first = await getPermix(event as any)
    const second = await getPermix(event as any, 'default')
    const flags = await getPermix(event as any, 'flags' as 'default')

    expect(second).toBe(first)
    expect(flags).not.toBe(first)
    expect(flags.check('beta.enabled')).toBe(true)
  })

  it('isolates requests', async () => {
    const alice = await getPermix(createEvent('alice') as any)
    const guest = await getPermix(createEvent(null) as any)

    expect(alice).not.toBe(guest)
    expect(alice.check('post.create')).toBe(true)
    expect(guest.check('post.create')).toBe(false)
  })

  it('keeps function rules working on the server', async () => {
    // The instance registry is generated per app; type this one by hand.
    const permix = (await getPermix(
      createEvent('alice') as any
    )) as unknown as Permix<{
      post: [{ name: 'update'; type: { authorId: string } }]
    }>

    expect(permix.check('post.update', { authorId: 'alice' })).toBe(true)
    expect(permix.check('post.update', { authorId: 'bob' })).toBe(false)
  })

  it('throws a 403 from requirePermission when the check fails', async () => {
    await expect(
      requirePermission(createEvent('alice') as any, 'post.create')
    ).resolves.toBeUndefined()

    await expect(
      requirePermission(createEvent(null) as any, 'post.create')
    ).rejects.toMatchObject({
      // h3 v1 reads `statusCode`, h3 v2 reads `status`.
      status: 403,
      statusCode: 403,
      statusMessage: 'Forbidden',
    })
  })

  it('marks the 403 as an expected h3 error so it is not logged as a crash', async () => {
    const error = await requirePermission(
      createEvent(null) as any,
      'post.create'
    ).catch((error: unknown) => error)

    // h3 v1 checks the constructor flag, h3 v2 the name.
    expect((error as any).constructor.__h3_error__).toBe(true)
    expect(error).toBeInstanceOf(Error)
    expect((error as Error).name).toBe('HTTPError')
    expect((error as any).unhandled).toBe(false)
    expect((error as any).toJSON()).toMatchObject({ status: 403 })
  })

  it('denies with a 403 when the rules throw for the context', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.resolveContext.mockImplementation(async () => undefined)
    const event = createEvent('alice')

    const permix = await getPermix(event as any)
    expect(permix.check('post.create')).toBe(false)
    await expect(
      requirePermission(event as any, 'post.create')
    ).rejects.toMatchObject({ status: 403 })
    expect(error).toHaveBeenCalledWith(
      expect.stringContaining('Running the "default" rules'),
      expect.any(TypeError)
    )
    error.mockRestore()
  })

  it('rejects an unknown instance instead of throwing', async () => {
    let result: Promise<unknown> | undefined
    expect(() => {
      result = getPermix(createEvent('alice') as any, 'nope' as any)
    }).not.toThrow()
    await expect(result).rejects.toThrow('Unknown instance "nope"')
  })

  it('fails closed when the context resolver throws', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.resolveContext.mockRejectedValue(new Error('session store down'))
    const event = createEvent('alice')

    const permix = await getPermix(event as any)
    const flags = await getPermix(event as any, 'flags' as 'default')
    expect(permix.isReady()).toBe(false)
    expect(flags.isReady()).toBe(false)
    // Denies instead of throwing `PermixNotReadyError`, so handlers that call
    // `check()` themselves reach their own 403 branch.
    expect(permix.check('post.create')).toBe(false)
    expect(
      (permix.check as (...args: unknown[]) => boolean)(
        (c: (path: string) => boolean) => !c('post.create')
      )
    ).toBe(false)
    expect(flags.check('beta.enabled')).toBe(false)
    await expect(
      requirePermission(event as any, 'post.create')
    ).rejects.toMatchObject({ status: 403 })
    // No context to return: `getPermixContext` rejects with the cause.
    await expect(getPermixContext(event as any)).rejects.toThrow(
      'session store down'
    )

    // Logged once per request, however many instances read it.
    expect(error).toHaveBeenCalledOnce()
    expect(error).toHaveBeenCalledWith(
      expect.stringContaining('server/permix.ts'),
      expect.any(Error)
    )
    expect(mocks.resolveContext).toHaveBeenCalledOnce()
    error.mockRestore()
  })

  it('reuses the state attached by the Nitro plugin', async () => {
    const event = createEvent('alice')
    event.context.$permix = createPermixRequestState(event)
    const state = event.context.$permix

    await getPermix(event as any)

    expect(event.context.$permix).toBe(state)
  })

  it('returns the resolver from definePermixContext', () => {
    const resolve = () => ({ userId: null })
    expect(definePermixContext(resolve as any)).toBe(resolve)
  })

  it('supports static rules via definePermix', () => {
    const definition = definePermix<{ post: ['read'] }>({
      post: { read: true },
    })
    expect(definition.rules(undefined)).toStrictEqual({ post: { read: true } })
  })

  it('explains a missing default instance', async () => {
    const { instances } = await import('#permix/instances')
    const { default: original } = instances as Record<string, unknown>
    delete (instances as Record<string, unknown>).default
    try {
      await expect(getPermix(createEvent('alice') as any)).rejects.toThrow(
        'No default instance'
      )
    } finally {
      ;(instances as Record<string, unknown>).default = original
    }
  })
})

describe('permix/nuxt server runtime', () => {
  it('attaches one lazy state per request in the Nitro plugin', async () => {
    const { default: plugin } = await import('./plugin')
    let onRequest: (event: any) => void = () => {}
    plugin({
      hooks: {
        hook: (_name: string, fn: (event: any) => void) => {
          onRequest = fn
        },
      },
    })

    const event = createEvent('alice')
    onRequest(event)
    const state = event.context.$permix
    onRequest(event)

    expect(state).toBeDefined()
    expect(event.context.$permix).toBe(state)
    expect(mocks.resolveContext).not.toHaveBeenCalled()
  })

  it('serves the context with no-store on h3 v1 and v2', async () => {
    const { default: handler } = await import('./handler')
    expect(handler.__is_handler__).toBe(true)

    const setHeader = vi.fn()
    const v1 = { ...createEvent('alice'), node: { res: { setHeader } } }
    await expect(handler(v1)).resolves.toStrictEqual({
      context: { userId: 'alice' },
    })
    expect(setHeader).toHaveBeenCalledWith('cache-control', 'private, no-store')

    const headers = new Headers()
    const v2 = { ...createEvent('bob'), res: { headers } }
    await expect(handler(v2)).resolves.toStrictEqual({
      context: { userId: 'bob' },
    })
    expect(headers.get('cache-control')).toBe('private, no-store')
  })

  it('answers a denied payload instead of a 500 when the resolver throws', async () => {
    const { default: handler } = await import('./handler')
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.resolveContext.mockRejectedValueOnce(new Error('session store down'))

    const event = { ...createEvent('alice'), node: { res: { setHeader() {} } } }
    await expect(handler(event)).resolves.toStrictEqual({ denied: true })
    expect(error).toHaveBeenCalledOnce()
    error.mockRestore()
  })
})
