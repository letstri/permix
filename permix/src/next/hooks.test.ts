import { describe, expect, it, vi } from 'vitest'

import { createPermix } from './permix'

const scope = vi.hoisted(() => ({
  request: null as Map<unknown, unknown> | null,
}))

// Simulates React's `cache()` in a Next.js server: memoized per request,
// uncached outside of one (for example at module scope).
vi.mock('react', async () => {
  const actual = await vi.importActual<typeof import('react')>('react')
  return {
    ...actual,
    cache:
      <T extends (...args: any[]) => any>(fn: T) =>
      (...args: Parameters<T>): ReturnType<T> => {
        if (!scope.request) {
          return fn(...args)
        }
        if (!scope.request.has(fn)) {
          scope.request.set(fn, fn(...args))
        }
        return scope.request.get(fn) as ReturnType<T>
      },
  }
})

function inRequest<T>(fn: () => T): T {
  scope.request = new Map()
  try {
    return fn()
  } finally {
    scope.request = null
  }
}

describe('next adapter-level hooks', () => {
  it('fires module-scope hooks for setup, ready and check in every request', () => {
    const permix = createPermix<{ post: ['create'] }>()
    const events: string[] = []
    permix.hook('setup', () => events.push('setup'))
    permix.hook('ready', () => events.push('ready'))
    permix.hook('check', ({ path }) => events.push(`check:${path}`))

    for (let i = 0; i < 2; i++) {
      inRequest(() => {
        permix.setup({ post: { create: true } })
        permix.check('post.create')
      })
    }

    expect(events).toStrictEqual([
      'setup',
      'ready',
      'check:post.create',
      'setup',
      'ready',
      'check:post.create',
    ])
  })

  it('removes a module-scope hook for every request', () => {
    const permix = createPermix<{ post: ['create'] }>()
    const onCheck = vi.fn()
    const remove = permix.hook('check', onCheck)

    inRequest(() => {
      permix.setup({ post: { create: true } })
      permix.check('post.create')
    })
    remove()
    inRequest(() => {
      permix.setup({ post: { create: true } })
      permix.check('post.create')
    })

    expect(onCheck).toHaveBeenCalledOnce()
  })

  it('fires hookOnce listeners for the first request only', () => {
    const permix = createPermix<{ post: ['create'] }>()
    const onReady = vi.fn()
    permix.hookOnce('ready', onReady)

    inRequest(() => {
      permix.setup({ post: { create: true } })
    })
    inRequest(() => {
      permix.setup({ post: { create: true } })
    })

    expect(onReady).toHaveBeenCalledOnce()
  })

  it('keeps requests isolated', () => {
    const permix = createPermix<{ post: ['create'] }>()

    inRequest(() => {
      permix.setup({ post: { create: true } })
    })

    expect(inRequest(() => permix.get().isReady())).toBe(false)
  })
})
