/// <reference types="node" />
import { AsyncLocalStorage } from 'node:async_hooks'

import { beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest'

import type { DehydratedState, Permix, ValidateDefinition } from '../core'
import { PermixError } from '../core'
import type { NextPermix } from './permix'
import { createPermix } from './permix'

// Simulates Next.js: inside a render, `cache()` memoizes per request (the
// current `scope`); in route handlers and server actions it does not memoize
// at all (`scope` is `null`).
const request = vi.hoisted(() => ({
  scope: new Map() as Map<unknown, unknown> | null,
}))

// Next.js exposes `AsyncLocalStorage` as a global in both runtimes.
Object.assign(globalThis, { AsyncLocalStorage })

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

interface Post {
  id: string
  authorId: string
}

type Definition = ValidateDefinition<{
  post: ['create', { name: 'update'; type: Post }]
}>

function startRequest() {
  request.scope = new Map()
}

function startRouteHandler() {
  request.scope = null
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 5))

function rulesFor(userId: string | null) {
  return {
    post: {
      create: !!userId,
      update: (post?: Post) => !!userId && post?.authorId === userId,
    },
  }
}

describe('next createPermix(rules)', () => {
  beforeEach(startRequest)

  it('resolves the rules on first use and checks asynchronously', async () => {
    const permix = createPermix<Definition>(async () => rulesFor('alice'))

    await expect(permix.check('post.create')).resolves.toBe(true)
    await expect(
      permix.check('post.update', { id: '1', authorId: 'alice' })
    ).resolves.toBe(true)
    await expect(
      permix.check('post.update', { id: '2', authorId: 'bob' })
    ).resolves.toBe(false)
    await expect(permix.dehydrate()).resolves.toStrictEqual({
      post: { create: true, update: false },
    })
  })

  it('runs the rules once per request, whatever the render order', async () => {
    const rules = vi.fn(async () => {
      await tick()
      return rulesFor('alice')
    })
    const permix = createPermix<Definition>(rules)

    // A layout and a page render concurrently.
    const [state, canCreate, instance] = await Promise.all([
      permix.dehydrate(),
      permix.check('post.create'),
      permix.get(),
    ])

    expect(rules).toHaveBeenCalledOnce()
    expect(state.post.create).toBe(true)
    expect(canCreate).toBe(true)
    expect(instance.isReady()).toBe(true)
    await expect(permix.get()).resolves.toBe(instance)
  })

  it('isolates requests', async () => {
    let user: string | null = 'alice'
    const permix = createPermix<Definition>(async () => rulesFor(user))

    const first = await permix.get()
    startRequest()
    user = null
    const second = await permix.get()

    expect(first).not.toBe(second)
    expect(first.check('post.create')).toBe(true)
    expect(second.check('post.create')).toBe(false)
  })

  it('works where cache() does not memoize (route handlers)', async () => {
    startRouteHandler()
    const rules = vi.fn(async () => rulesFor('alice'))
    const permix = createPermix<Definition>(rules)

    await expect(permix.check('post.create')).resolves.toBe(true)

    // One `get()` serves several synchronous checks.
    const instance = await permix.get()
    expect(instance.check('post.create')).toBe(true)
    expect(rules).toHaveBeenCalledTimes(2)
  })

  it('shares a rejected setup within the request', async () => {
    const rules = vi.fn(async () => {
      throw new Error('session store down')
    })
    const permix = createPermix<Definition>(rules)

    await expect(permix.check('post.create')).rejects.toThrow(
      'session store down'
    )
    await expect(permix.dehydrate()).rejects.toThrow('session store down')
    expect(rules).toHaveBeenCalledOnce()
  })

  it.each([
    ['in a render', startRequest],
    ['in a route handler', startRouteHandler],
  ])(
    'lets hooks use the helper while it is setting up, but not the rules callback (%s)',
    async (_, start) => {
      start()
      const nested: Promise<unknown>[] = []
      let fromRules: Promise<unknown> | undefined
      const rules = vi.fn(() => {
        // Re-entrant call from inside the rules callback: it would wait for
        // itself, so it rejects instead of hanging.
        fromRules = permix.get()
        fromRules.catch(() => {})
        return rulesFor('alice')
      })
      const permix = createPermix<Definition>(rules)
      const onSetup = vi.fn(() => {
        nested.push(permix.get())
      })
      const onReady = vi.fn(async () => {
        nested.push(permix.get())
        await permix.getRules()
      })
      permix.hook('setup', onSetup)
      permix.hook('ready', onReady)

      const instance = await permix.get()

      await expect(fromRules).rejects.toThrow(PermixError)
      await expect(Promise.all(nested)).resolves.toStrictEqual([
        instance,
        instance,
      ])
      expect(rules).toHaveBeenCalledOnce()
      expect(onSetup).toHaveBeenCalledOnce()
      expect(onReady).toHaveBeenCalledOnce()
    }
  )

  it.each([
    ['in a render', startRequest],
    ['in a route handler', startRouteHandler],
  ])(
    'rejects instead of hanging when the rules callback awaits the helper (%s)',
    async (_, start) => {
      start()
      const permix = createPermix<Definition>(async () => {
        await permix.check('post.create')
        return rulesFor('alice')
      })

      await expect(permix.get()).rejects.toThrow(PermixError)
    }
  )

  it('accepts rules from a template', async () => {
    const guest = createPermix<Definition>().template(rulesFor(null))
    const permix = createPermix<Definition>(guest)

    await expect(permix.check('post.create')).resolves.toBe(false)
  })

  describe('types', () => {
    it('keeps createPermix<D>() synchronous', () => {
      const permix = createPermix<Definition>()
      permix.setup(rulesFor(null))

      expectTypeOf(permix.setup).toBeFunction()
      expectTypeOf(permix.check('post.create')).toEqualTypeOf<boolean>()
      expectTypeOf(permix.get()).toEqualTypeOf<Permix<Definition>>()
      expectTypeOf(permix.dehydrate()).toEqualTypeOf<
        DehydratedState<Definition>
      >()
    })

    it('keeps ReturnType<typeof createPermix<D>> synchronous', () => {
      // `ReturnType` reads the last overload; it must stay the 4.x helper.
      expectTypeOf<ReturnType<typeof createPermix<Definition>>>().toEqualTypeOf<
        NextPermix<Definition>
      >()
      expectTypeOf<
        ReturnType<ReturnType<typeof createPermix<Definition>>['check']>
      >().toEqualTypeOf<boolean>()
    })

    it('makes createPermix<D>(rules) asynchronous', () => {
      const permix = createPermix<Definition>(() => rulesFor(null))

      expectTypeOf(permix).not.toHaveProperty('setup')
      expectTypeOf(permix.check('post.create')).toEqualTypeOf<
        Promise<boolean>
      >()
      expectTypeOf(permix.get()).toEqualTypeOf<Promise<Permix<Definition>>>()
      expectTypeOf(permix.dehydrate()).toEqualTypeOf<
        Promise<DehydratedState<Definition>>
      >()

      // Type-only: never called.
      const typeOnly = async () => {
        // @ts-expect-error `post.update` takes a `Post`
        await permix.check('post.update', { id: 1 })
      }
      expectTypeOf(typeOnly).toBeFunction()
    })
  })
})
