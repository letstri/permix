/** @vitest-environment node */

import { beforeEach, describe, expect, it, vi } from 'vitest'

import { definePermix } from '../../define'

const mocks = vi.hoisted(() => ({
  resolveContext: vi.fn(),
}))

vi.mock('#imports', () => ({
  createError: (input: { statusCode: number; statusMessage?: string }) =>
    Object.assign(new Error(input.statusMessage), input),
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
    const permix = await getPermix(createEvent('alice') as any)

    expect(permix.check('post.update', { authorId: 'alice' })).toBe(true)
    expect(permix.check('post.update', { authorId: 'bob' })).toBe(false)
  })

  it('throws a 403 from requirePermission when the check fails', async () => {
    await expect(
      requirePermission(createEvent('alice') as any, 'post.create')
    ).resolves.toBeUndefined()

    await expect(
      requirePermission(createEvent(null) as any, 'post.create')
    ).rejects.toMatchObject({ statusCode: 403, statusMessage: 'Forbidden' })
  })

  it('rejects an unknown instance', async () => {
    await expect(
      Promise.resolve().then(() =>
        getPermix(createEvent('alice') as any, 'nope' as any)
      )
    ).rejects.toThrow('Unknown instance "nope"')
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
})
