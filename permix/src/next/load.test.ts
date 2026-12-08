import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { ValidateDefinition } from '../core'
import { PermixNotReadyError } from '../core'
import { createPermix } from './permix'

// Simulates Next.js: inside a render, `cache()` memoizes per request (the
// current `scope`); in route handlers and server actions it does not memoize
// at all (`scope` is `null`).
const request = vi.hoisted(() => ({
  scope: new Map() as Map<unknown, unknown> | null,
}))

vi.mock('react', async () => {
  const actual = await vi.importActual<typeof import('react')>('react')
  return {
    ...actual,
    cache:
      <T extends (...args: any[]) => any>(fn: T) =>
      (...args: Parameters<T>): ReturnType<T> => {
        const { scope } = request
        if (!scope) {
          return fn(...args)
        }
        if (!scope.has(fn)) {
          scope.set(fn, fn(...args))
        }
        return scope.get(fn) as ReturnType<T>
      },
  }
})

type Definition = ValidateDefinition<{ post: ['create', 'read'] }>

function startRequest() {
  request.scope = new Map()
}

function startRouteHandler() {
  request.scope = null
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 5))

describe('next load', () => {
  beforeEach(startRequest)

  it('sets up the request instance and returns it', async () => {
    const permix = createPermix<Definition>()

    const instance = await permix.load({ post: { create: true, read: false } })

    expect(instance).toBe(permix.get())
    expect(instance.check('post.create')).toBe(true)
    expect(permix.check('post.read')).toBe(false)
  })

  it('runs the callback once per request, whatever the render order', async () => {
    const permix = createPermix<Definition>()
    const rules = vi.fn(async () => {
      await tick()
      return { post: { create: true, read: true } }
    })
    const loadPermix = () => permix.load(rules)

    // A page and the layout above it render concurrently.
    const [page, layout] = await Promise.all([loadPermix(), loadPermix()])

    expect(rules).toHaveBeenCalledOnce()
    expect(page).toBe(layout)
    expect(page.check('post.create')).toBe(true)
  })

  it('isolates requests', async () => {
    const permix = createPermix<Definition>()

    const first = await permix.load({ post: { create: true, read: true } })
    startRequest()
    const second = await permix.load({ post: { create: false, read: true } })

    expect(first).not.toBe(second)
    expect(first.check('post.create')).toBe(true)
    expect(second.check('post.create')).toBe(false)
  })

  it('returns a ready instance where cache() does not memoize', async () => {
    startRouteHandler()
    const permix = createPermix<Definition>()

    const instance = await permix.load(async () => ({
      post: { create: true, read: true },
    }))

    expect(instance.isReady()).toBe(true)
    expect(instance.check('post.create')).toBe(true)
    // The helper's sync `check()` has no request scope to read from here.
    expect(() => permix.check('post.create')).toThrow(PermixNotReadyError)
  })

  it('shares a rejected setup within the request', async () => {
    const permix = createPermix<Definition>()
    const rules = vi.fn(async () => {
      throw new Error('session store down')
    })

    await expect(permix.load(rules)).rejects.toThrow('session store down')
    await expect(permix.load(rules)).rejects.toThrow('session store down')
    expect(rules).toHaveBeenCalledOnce()
  })

  it('lets user code call load() again while it is setting up', async () => {
    const permix = createPermix<Definition>()
    const rules = { post: { create: true, read: true } }
    const nested: Promise<unknown>[] = []
    const onSetup = vi.fn(() => {
      nested.push(permix.load(rules))
    })
    permix.hook('setup', onSetup)

    const instance = await permix.load(() => {
      // Re-entrant call from inside the rules callback.
      nested.push(permix.load(rules))
      return rules
    })

    expect(onSetup).toHaveBeenCalledOnce()
    await expect(Promise.all(nested)).resolves.toStrictEqual([
      instance,
      instance,
    ])
  })

  it('fires setup hooks once per load', async () => {
    const permix = createPermix<Definition>()
    const onSetup = vi.fn()
    permix.hook('setup', onSetup)

    await Promise.all([
      permix.load({ post: { create: true, read: true } }),
      permix.load({ post: { create: true, read: true } }),
    ])

    expect(onSetup).toHaveBeenCalledOnce()
  })
})
