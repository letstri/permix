import type { MiddlewareFunction } from 'react-router'
import {
  createContext,
  createMemoryRouter,
  createStaticHandler,
  isRouteErrorResponse,
  redirect,
  RouterContextProvider,
} from 'react-router'
import { describe, expect, expectTypeOf, it, vi } from 'vitest'

import type { Permix, ValidateDefinition } from '../core'
import {
  createPermix as createCorePermix,
  PermixError,
  PermixNotFoundError,
} from '../core'
import { createComponents, usePermix } from '../react'
import { createPermix } from './permix'

interface Post {
  id: string
  authorId: string
}

type Definition = ValidateDefinition<{
  post: [
    { name: 'create'; type: Post },
    { name: 'read'; type: Post },
    { name: 'update'; type: Post },
  ]
}>

function rulesFor(userId: string | null) {
  return {
    post: {
      create: !!userId,
      read: true,
      update: (post?: Post) => !!userId && post?.authorId === userId,
    },
  }
}

const userIdFrom = (request: Request) => request.headers.get('x-user')

/** React Router's middleware arguments for a request to `url`. */
function args(user: string | null = 'alice', url = 'http://test/') {
  return {
    request: new Request(url, { headers: user ? { 'x-user': user } : {} }),
    url: new URL(url),
    pattern: '/',
    params: {},
    context: new RouterContextProvider(),
  }
}

/** Status of a thrown `data()` (before React Router turns it into a response). */
function statusOf(error: unknown) {
  return (error as { init?: ResponseInit }).init?.status
}

async function caught(fn: () => unknown): Promise<unknown> {
  try {
    await fn()
  } catch (error) {
    return error
  }
  throw new Error('Expected a throw')
}

describe('react-router createPermix', () => {
  describe('setupMiddleware', () => {
    it('stores an instance in the router context and calls next', async () => {
      const permix = createPermix<Definition>()
      const route = args()
      const next = vi.fn(async () => 'response')

      const result = await permix.setupMiddleware(({ request }) =>
        rulesFor(userIdFrom(request))
      )(route, next)

      expect(result).toBe('response')
      expect(next).toHaveBeenCalledOnce()
      expect(permix.getOrThrow(route.context).check('post.create')).toBe(true)
      expect(route.context.get(permix.context)).toBe(permix.get(route.context))
    })

    it('accepts a plain rules object', async () => {
      const permix = createPermix<Definition>()
      const route = args()

      await permix.setupMiddleware(rulesFor(null))(route, async () => null)

      expect(permix.getOrThrow(route.context).check('post.create')).toBe(false)
    })

    it('passes request and context to the callback', async () => {
      const permix = createPermix<Definition>()
      const userContext = createContext<string | null>(null)
      const route = args(null)
      route.context.set(userContext, 'bob')

      await permix.setupMiddleware(({ context }) =>
        rulesFor(context.get(userContext))
      )(route, async () => null)

      expect(
        permix
          .getOrThrow(route.context)
          .check('post.update', { id: '1', authorId: 'bob' })
      ).toBe(true)
    })

    it('passes the full middleware args to the callback', async () => {
      const permix = createPermix<Definition>()
      const callback = vi.fn(() => rulesFor('alice'))
      const route = {
        ...args('alice', 'http://test/posts/1'),
        pattern: '/posts/:id',
        params: { id: '1' },
      }

      await permix.setupMiddleware(callback)(route, async () => null)

      expect(callback).toHaveBeenCalledWith(route)
    })

    it('passes params, url and pattern in a real router', async () => {
      const permix = createPermix<Definition>()
      let received: unknown
      const handler = createStaticHandler([
        {
          path: '/posts/:id',
          middleware: [
            permix.setupMiddleware(({ params, url, pattern }) => {
              expectTypeOf(params.id).toEqualTypeOf<string | undefined>()
              received = { id: params.id, pathname: url.pathname, pattern }
              return rulesFor(null)
            }),
          ],
          loader: () => null,
        },
      ])

      const request = new Request('http://test/posts/42')
      await handler.query(request, {
        requestContext: new RouterContextProvider(),
        generateMiddlewareResponse: async (run) => {
          const context = await run(request)
          return context instanceof Response ? context : Response.json(null)
        },
      })

      expect(received).toStrictEqual({
        id: '42',
        pathname: '/posts/42',
        pattern: '/posts/:id',
      })
    })

    it('keeps requests isolated', async () => {
      const permix = createPermix<Definition>()
      const middleware = permix.setupMiddleware(async ({ request }) => {
        const user = userIdFrom(request)
        // Resolve the second request first.
        await new Promise((resolve) => setTimeout(resolve, user ? 10 : 0))
        return rulesFor(user)
      })
      const alice = args('alice')
      const guest = args(null)

      await Promise.all([
        middleware(alice, async () => null),
        middleware(guest, async () => null),
      ])

      expect(permix.getOrThrow(alice.context).check('post.create')).toBe(true)
      expect(permix.getOrThrow(guest.context).check('post.create')).toBe(false)
    })
  })

  describe('get', () => {
    it('returns null without setup and getOrThrow throws', () => {
      const permix = createPermix<Definition>()
      const { context } = args()

      expect(permix.get(context)).toBeNull()
      expect(permix.getRules(context)).toBeNull()
      expect(() => permix.getOrThrow(context)).toThrow(PermixNotFoundError)
      expect(() => permix.dehydrate(context)).toThrow(PermixNotFoundError)
    })

    it('dehydrates the request rules', async () => {
      const permix = createPermix<Definition>()
      const route = args()

      await permix.setupMiddleware(rulesFor('alice'))(route, async () => null)

      expect(permix.dehydrate(route.context)).toStrictEqual({
        post: { create: true, read: true, update: false },
      })
      expect(permix.getRules(route.context)?.post.read).toBe(true)
    })
  })

  describe('checkMiddleware', () => {
    it('calls next when allowed', async () => {
      const permix = createPermix<Definition>()
      const route = args()
      await permix.setupMiddleware(rulesFor('alice'))(route, async () => null)

      await expect(
        permix.checkMiddleware('post.create')(route, async () => 'ok')
      ).resolves.toBe('ok')
    })

    it('throws a 403 response when denied and skips next', async () => {
      const permix = createPermix<Definition>()
      const route = args(null)
      await permix.setupMiddleware(rulesFor(null))(route, async () => null)
      const next = vi.fn(async () => 'ok')

      const error = await caught(() =>
        permix.checkMiddleware('post.create')(route, next)
      )

      expect(statusOf(error)).toBe(403)
      expect(error).toMatchObject({ data: 'Forbidden' })
      expect(next).not.toHaveBeenCalled()
    })

    it('throws PermixNotFoundError without setupMiddleware', async () => {
      const permix = createPermix<Definition>()

      await expect(
        permix.checkMiddleware('post.read')(args(), async () => null)
      ).rejects.toThrow(PermixNotFoundError)
    })

    it('throws what onForbidden throws', async () => {
      const onForbidden = vi.fn(({ request, path }) => {
        throw redirect(`/login?from=${new URL(request.url).pathname}&p=${path}`)
      })
      const permix = createPermix<Definition>({ onForbidden })
      const route = args(null, 'http://test/posts/new')
      await permix.setupMiddleware(rulesFor(null))(route, async () => null)

      const error = await caught(() =>
        permix.checkMiddleware('post.create')(route, async () => null)
      )

      expect(error).toBeInstanceOf(Response)
      expect((error as Response).headers.get('Location')).toBe(
        '/login?from=/posts/new&p=post.create'
      )
      expect(onForbidden).toHaveBeenCalledWith(
        expect.objectContaining({
          path: 'post.create',
          context: route.context,
          request: route.request,
        })
      )
    })

    it('rejects a promise from onForbidden instead of ignoring it', async () => {
      const permix = createPermix<Definition>({
        // @ts-expect-error `onForbidden` must throw synchronously
        onForbidden: async () => {
          throw redirect('/login')
        },
      })
      const route = args(null)
      await permix.setupMiddleware(rulesFor(null))(route, async () => null)

      const error = await caught(() =>
        permix.checkMiddleware('post.create')(route, async () => null)
      )

      expect(error).toBeInstanceOf(PermixError)
      expect((error as Error).message).toMatch(/synchronously/)
    })

    it('accepts a function declaration that conditionally throws', () => {
      function onForbidden({ request }: { request: Request }) {
        if (request.headers.get('accept') === 'text/html') {
          throw redirect('/login')
        }
      }
      createPermix<Definition>({ onForbidden })

      // Type-only: never called.
      const typeOnly = () => {
        async function asyncOnForbidden() {
          throw redirect('/login')
        }
        // @ts-expect-error a named async function is rejected too
        createPermix<Definition>({ onForbidden: asyncOnForbidden })
        // @ts-expect-error so is a returned promise
        createPermix<Definition>({ onForbidden: () => Promise.resolve() })
      }
      expectTypeOf(typeOnly).toBeFunction()
    })

    it('fails closed when onForbidden returns', async () => {
      const permix = createPermix<Definition>({ onForbidden: () => {} })
      const route = args(null)
      await permix.setupMiddleware(rulesFor(null))(route, async () => null)

      const error = await caught(() =>
        permix.checkMiddleware('post.create')(route, async () => null)
      )

      expect(statusOf(error)).toBe(403)
    })
  })

  describe('checkOrThrow', () => {
    it('passes entity data and throws synchronously when denied', async () => {
      const permix = createPermix<Definition>()
      const route = args('alice')
      await permix.setupMiddleware(rulesFor('alice'))(route, async () => null)

      expect(() => {
        permix.checkOrThrow(route, 'post.update', {
          id: '1',
          authorId: 'alice',
        })
      }).not.toThrow()

      let error: unknown
      try {
        permix.checkOrThrow(route, 'post.update', { id: '2', authorId: 'bob' })
      } catch (error_) {
        error = error_
      }
      expect(statusOf(error)).toBe(403)
    })

    it('throws a redirect from onForbidden synchronously', async () => {
      const permix = createPermix<Definition>({
        onForbidden: () => {
          throw redirect('/login')
        },
      })
      const route = args(null)
      await permix.setupMiddleware(rulesFor(null))(route, async () => null)

      expect(() => {
        permix.checkOrThrow(route, 'post.create')
      }).toThrow(Response)
    })
  })

  describe('hooks and templates', () => {
    it('forwards events from every request instance', async () => {
      const permix = createPermix<Definition>()
      const setup = vi.fn()
      const check = vi.fn()
      permix.hook('setup', setup)
      permix.hook('check', check)

      const route = args()
      await permix.setupMiddleware(rulesFor('alice'))(route, async () => null)
      permix.getOrThrow(route.context).check('post.read')

      expect(setup).toHaveBeenCalledOnce()
      expect(check).toHaveBeenCalledWith(
        expect.objectContaining({ path: 'post.read' })
      )
    })

    it('creates templates', async () => {
      const permix = createPermix<Definition>()
      const guest = permix.template(rulesFor(null))
      const route = args()

      await permix.setupMiddleware(guest())(route, async () => null)

      expect(permix.getOrThrow(route.context).check('post.create')).toBe(false)
    })
  })

  describe('static handler (framework mode server)', () => {
    function createHandler() {
      const permix = createPermix<Definition>()
      const posts: Record<string, Post> = {
        '1': { id: '1', authorId: 'alice' },
      }
      const actionInstances: unknown[] = []

      const handler = createStaticHandler([
        {
          id: 'root',
          path: '/',
          middleware: [
            permix.setupMiddleware(({ request }) =>
              rulesFor(userIdFrom(request))
            ),
          ],
          loader: ({ context }) => ({ permix: permix.dehydrate(context) }),
          children: [
            {
              id: 'new',
              path: 'posts/new',
              middleware: [permix.checkMiddleware('post.create')],
              loader: () => 'new post form',
            },
            {
              id: 'post',
              path: 'posts/:id',
              loader: ({ request, context, params }) => {
                actionInstances.push(permix.get(context))
                const post = posts[params.id!]
                permix.checkOrThrow({ request, context }, 'post.read', post)
                return post
              },
              action: ({ request, context, params }) => {
                actionInstances.push(permix.get(context))
                permix.checkOrThrow(
                  { request, context },
                  'post.update',
                  posts[params.id!]
                )
                return 'updated'
              },
            },
          ],
        },
      ])

      async function query(path: string, user: string | null, init = {}) {
        const result = await handler.query(
          new Request(`http://test${path}`, {
            headers: user ? { 'x-user': user } : {},
            ...init,
          }),
          {
            requestContext: new RouterContextProvider(),
            generateMiddlewareResponse: async (run) => {
              const context = await run(
                new Request(`http://test${path}`, {
                  headers: user ? { 'x-user': user } : {},
                  ...init,
                })
              )
              return context instanceof Response
                ? context
                : Response.json(context, { status: context.statusCode })
            },
          }
        )
        if (!(result instanceof Response)) {
          throw new TypeError('Expected a Response')
        }
        return result
      }

      async function json(path: string, user: string | null) {
        const response = await query(path, user)
        return response.json()
      }

      return { query, json, actionInstances }
    }

    it('dehydrates per request in the root loader', async () => {
      const { json } = createHandler()

      const alice = await json('/', 'alice')
      const guest = await json('/', null)

      expect(alice.loaderData.root.permix.post.create).toBe(true)
      expect(guest.loaderData.root.permix.post.create).toBe(false)
    })

    it('blocks child loaders with checkMiddleware', async () => {
      const { query, json } = createHandler()

      const allowed = await json('/posts/new', 'alice')
      expect(allowed.loaderData.new).toBe('new post form')

      const denied = await query('/posts/new', null)
      expect(denied.status).toBe(403)
    })

    it('shares one instance between an action and its loaders', async () => {
      const { query, actionInstances } = createHandler()

      const response = await query('/posts/1', 'alice', { method: 'POST' })

      expect(response.status).toBe(200)
      expect(actionInstances).toHaveLength(2)
      expect(actionInstances[0]).not.toBeNull()
      expect(actionInstances[1]).toBe(actionInstances[0])
    })

    it('denies an action with checkOrThrow', async () => {
      const { query } = createHandler()

      const response = await query('/posts/1', 'bob', { method: 'POST' })

      expect(response.status).toBe(403)
    })
  })

  describe('memory router (SPA and data mode)', () => {
    it('runs as client middleware with a context from getContext', async () => {
      const permix = createPermix<Definition>()
      let user: string | null = null

      const router = createMemoryRouter(
        [
          {
            id: 'root',
            path: '/',
            middleware: [permix.setupMiddleware(() => rulesFor(user))],
            children: [
              { index: true, loader: () => 'home' },
              {
                id: 'new',
                path: 'posts/new',
                middleware: [permix.checkMiddleware('post.create')],
                loader: () => 'new post form',
              },
            ],
          },
        ],
        { getContext: () => new RouterContextProvider() }
      )
      await router.initialize().navigate('/posts/new')

      const error = router.state.errors?.new ?? router.state.errors?.root
      expect(isRouteErrorResponse(error)).toBe(true)
      expect(error).toMatchObject({ status: 403 })

      user = 'alice'
      await router.navigate('/')
      await router.navigate('/posts/new')

      expect(router.state.errors).toBeNull()
      expect(router.state.loaderData.new).toBe('new post form')
      router.dispose()
    })
  })

  describe('getContext seeding (SPA)', () => {
    it('shares one client instance between components and route checks', async () => {
      const permix = createPermix<Definition>()
      const clientPermix = createCorePermix<Definition>()
      clientPermix.setup(rulesFor(null))

      const router = createMemoryRouter(
        [
          {
            id: 'root',
            path: '/',
            children: [
              { index: true, loader: () => 'home' },
              {
                id: 'new',
                path: 'posts/new',
                middleware: [permix.checkMiddleware('post.create')],
                loader: ({ context }) =>
                  permix.getOrThrow(context) === clientPermix,
              },
            ],
          },
        ],
        {
          getContext: () => {
            const context = new RouterContextProvider()
            context.set(permix.context, clientPermix)
            return context
          },
        }
      )
      await router.initialize().navigate('/posts/new')
      expect(router.state.errors).not.toBeNull()

      clientPermix.setup(rulesFor('alice'))
      await router.navigate('/')
      await router.navigate('/posts/new')

      expect(router.state.errors).toBeNull()
      expect(router.state.loaderData.new).toBe(true)
      router.dispose()
    })
  })

  describe('types', () => {
    it('fits React Router middleware types on server and client', () => {
      const permix = createPermix<Definition>()

      expectTypeOf(permix.setupMiddleware(rulesFor(null))).toExtend<
        MiddlewareFunction<Response>
      >()
      // `Route.MiddlewareFunction` passes route-typed params.
      expectTypeOf(permix.setupMiddleware(() => rulesFor(null))).toExtend<
        (
          args: Omit<Parameters<MiddlewareFunction>[0], 'params'> & {
            params: { id: string }
          },
          next: () => Promise<Response>
        ) => Promise<Response | void>
      >()
      expectTypeOf(permix.checkMiddleware('post.create')).toExtend<
        MiddlewareFunction<Response>
      >()
      expectTypeOf(permix.checkMiddleware('post.create')).toExtend<
        MiddlewareFunction<Record<string, unknown>>
      >()
    })

    it('types paths and entity data', () => {
      const permix = createPermix<Definition>()
      const route = args()

      // Type-only: never called.
      const typeOnly = () => {
        // @ts-expect-error unknown path
        permix.checkMiddleware('post.publish')
        // @ts-expect-error `post.update` takes a `Post`
        permix.checkOrThrow(route, 'post.update', { id: 1 })
      }
      expectTypeOf(typeOnly).toBeFunction()
      expectTypeOf(
        permix.get(route.context)
      ).toEqualTypeOf<Permix<Definition> | null>()
    })

    it('works as the type source for permix/react', () => {
      const permix = createPermix<Definition>()

      expectTypeOf(createComponents(permix).Check).toBeFunction()
      expectTypeOf<
        ReturnType<typeof usePermix<typeof permix.$inferDefinition>>['check']
      >().toEqualTypeOf<Permix<Definition>['check']>()
      // `usePermix(permix)` infers the definition from the helper. Type-only:
      // the function is never called, so the hook never runs.
      const useInferred = () => usePermix(permix)
      expectTypeOf<ReturnType<typeof useInferred>['check']>().toEqualTypeOf<
        Permix<Definition>['check']
      >()
    })

    it('accepts the definition as a type argument alone', () => {
      // For server-only helpers (e.g. `permix/next` with a rules function).
      const useTyped = () => usePermix<Definition>()
      expectTypeOf<ReturnType<typeof useTyped>['check']>().toEqualTypeOf<
        Permix<Definition>['check']
      >()
      expectTypeOf(createComponents<Definition>().Check).toBeFunction()
    })
  })
})
