/** @vitest-environment node */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSSRApp, defineComponent, h } from 'vue'
import { renderToString } from 'vue/server-renderer'

const nuxt = vi.hoisted(() => ({
  app: null as any,
  event: null as any,
  url: new URL('http://localhost/'),
  routeRules: {} as Record<string, any>,
}))

vi.mock('#imports', async () => {
  const vue = await import('vue')
  return {
    computed: vue.computed,
    defineComponent: vue.defineComponent,
    shallowRef: vue.shallowRef,
    triggerRef: vue.triggerRef,
    defineNuxtPlugin: (plugin: any) => plugin,
    defineNuxtRouteMiddleware: (middleware: any) => middleware,
    useNuxtApp: () => nuxt.app,
    useRequestEvent: () => nuxt.event,
    useRequestURL: () => nuxt.url,
    useRuntimeConfig: () => ({
      app: { baseURL: '/base/' },
      public: { permix: { endpoint: '/_permix' } },
    }),
    getRouteRules: () => nuxt.routeRules,
    navigateTo: (to: string) => ({ redirect: to }),
    abortNavigation: (error: unknown) => ({ aborted: error }),
    createError: (input: object) =>
      Object.assign(new Error('Forbidden'), input),
  }
})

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
      flags: definePermix<{ beta: ['enabled'] }, { beta: boolean }>(
        ({ beta }) => ({ beta: { enabled: beta } })
      ),
    },
  }
})

const { default: plugin } = await import('./plugin')
const { setupOnServer } = await import('./setup')
const { default: middleware } = await import('./middleware')
const { usePermix, refreshPermix } = await import('./composables')
const { PermixCheck } = await import('./components')
const { createPermixAppState } = await import('./state')

function createNuxtApp(payload: Record<string, any> = {}) {
  const hooks = new Map<string, () => void>()
  nuxt.app = {
    payload: { serverRendered: true, ...payload },
    isHydrating: false,
    hooks: {
      hookOnce: (name: string, fn: () => void) => hooks.set(name, fn),
    },
  }
  return { app: nuxt.app, callHook: (name: string) => hooks.get(name)?.() }
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('permix/nuxt app runtime', () => {
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    nuxt.routeRules = {}
    nuxt.url = new URL('http://localhost/')
    fetchMock = vi.fn(async () => ({
      context: { userId: 'alice', beta: true },
    }))
    ;(globalThis as any).$fetch = fetchMock
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    delete (globalThis as any).$fetch
  })

  describe('permix/nuxt app state', () => {
    it('sets up every instance from one context', () => {
      createNuxtApp()
      const state = createPermixAppState(async () => null)

      state.apply({ userId: 'alice', beta: false })

      expect(state.instances.default.check('post.create')).toBe(true)
      expect(state.instances.flags.check('beta.enabled')).toBe(false)
      expect(state.version.value).toBe(1)
    })

    it('resolves `resolved` even when loading fails', async () => {
      const state = createPermixAppState(async () => {
        throw new Error('offline')
      })

      await expect(state.refresh()).rejects.toThrow('offline')
      await expect(state.resolved).resolves.toBeUndefined()
      expect(state.instances.default.isReady()).toBe(false)
    })
  })

  describe('permix/nuxt plugin on the server', () => {
    function createEvent(context: unknown, routeRules?: object) {
      return {
        context: {
          $permix: { context: vi.fn(async () => context) },
          _nitro: routeRules ? { routeRules } : undefined,
        },
      }
    }

    it('applies the request context and puts it in the payload', async () => {
      const { app } = createNuxtApp()
      const event = createEvent({ userId: 'alice', beta: true })
      const state = createPermixAppState(async () => null)
      app._permix = state

      await setupOnServer(app, state, { event, path: '/', prerender: false })

      expect(app.payload.permix).toStrictEqual({
        context: { userId: 'alice', beta: true },
      })
      expect(app._permix.visible.value).toBe(true)
      expect(app._permix.instances.default.check('post.create')).toBe(true)
    })

    it.each([
      ['swr (Nitro rules)', { cache: { swr: true, maxAge: 60 } }, {}],
      ['isr (Nitro rules)', { isr: 60 }, {}],
      ['prerender (app rules)', undefined, { prerender: true }],
      ['ssr: false (app rules)', undefined, { ssr: false }],
    ])(
      'keeps %s pages free of permissions',
      async (_name, nitroRules, appRules) => {
        const { app } = createNuxtApp()
        const event = createEvent({ userId: 'alice', beta: true }, nitroRules)
        nuxt.routeRules = appRules
        const state = createPermixAppState(async () => null)
        app._permix = state

        await setupOnServer(app, state, { event, path: '/', prerender: false })

        expect(app.payload.permix).toBeNull()
        expect(event.context.$permix.context).not.toHaveBeenCalled()
        expect(app._permix.visible.value).toBe(false)
      }
    )

    it('keeps prerendered pages free of permissions', async () => {
      const { app } = createNuxtApp()
      const event = createEvent({ userId: 'alice', beta: true })
      const state = createPermixAppState(async () => null)

      await setupOnServer(app, state, { event, path: '/', prerender: true })

      expect(app.payload.permix).toBeNull()
    })
  })

  describe('permix/nuxt plugin in the browser', () => {
    it('reuses the server context from the payload without fetching', async () => {
      const { app } = createNuxtApp({
        permix: { context: { userId: 'bob', beta: false } },
      })

      await plugin.setup(app)

      expect(fetchMock).not.toHaveBeenCalled()
      expect(app._permix.visible.value).toBe(true)
      // Function rules run in the browser with the same context.
      expect(
        app._permix.instances.default.check('post.update', { authorId: 'bob' })
      ).toBe(true)
    })

    it('fetches the context on shared pages and shows it after hydration', async () => {
      const { app, callHook } = createNuxtApp({ permix: null })
      app.isHydrating = true

      await plugin.setup(app)
      await flush()

      expect(fetchMock).toHaveBeenCalledWith('/base/_permix')
      // Instances are ready for route middleware…
      expect(app._permix.instances.default.check('post.create')).toBe(true)
      // …but components wait for hydration to avoid a mismatch.
      expect(app._permix.visible.value).toBe(false)

      callHook('app:suspense:resolve')
      await flush()
      expect(app._permix.visible.value).toBe(true)
    })

    it('fetches the context in SPA mode', async () => {
      const { app } = createNuxtApp({ serverRendered: false })

      await plugin.setup(app)
      await flush()

      expect(fetchMock).toHaveBeenCalledOnce()
      expect(app._permix.visible.value).toBe(true)
    })
  })

  describe('usePermix', () => {
    function setup(context: unknown, visible = true) {
      createNuxtApp()
      const state = createPermixAppState(async () => ({
        userId: 'bob',
        beta: true,
      }))
      nuxt.app._permix = state
      if (context) {
        state.apply(context)
      }
      state.visible.value = visible
      return state
    }

    it('returns false instead of throwing before the context loads', () => {
      setup(null, false)
      const { check, isReady } = usePermix()

      expect(check('post.create')).toBe(false)
      expect(isReady.value).toBe(false)
    })

    it('checks named instances', () => {
      setup({ userId: 'alice', beta: true })

      expect(usePermix().check('post.create')).toBe(true)
      expect(usePermix('flags' as 'default').check('beta.enabled')).toBe(true)
      expect(() => usePermix('nope' as any)).toThrow('Unknown instance "nope"')
    })

    it('re-renders components on refreshPermix()', async () => {
      setup({ userId: null, beta: false })

      const Probe = defineComponent(() => {
        const { check } = usePermix()
        return () =>
          h('div', [
            String(check('post.create')),
            h(
              PermixCheck,
              { path: 'post.update', data: { authorId: 'bob' } },
              {
                default: () => 'edit',
                otherwise: () => 'read-only',
              }
            ),
          ])
      })

      await expect(renderToString(createSSRApp(Probe))).resolves.toBe(
        '<div>false<!--[-->read-only<!--]--></div>'
      )

      await refreshPermix()

      await expect(renderToString(createSSRApp(Probe))).resolves.toBe(
        '<div>true<!--[-->edit<!--]--></div>'
      )
    })

    it('renders the default slot with reverse when the check fails', async () => {
      setup({ userId: null, beta: false })

      const html = await renderToString(
        createSSRApp(() =>
          h(
            PermixCheck,
            { path: 'post.create', reverse: true },
            {
              default: () => 'sign in to post',
            }
          )
        )
      )

      expect(html).toBe('<!--[-->sign in to post<!--]-->')
    })
  })

  describe('permix route middleware', () => {
    function setup(context: unknown) {
      createNuxtApp()
      const state = createPermixAppState(async () => context)
      nuxt.app._permix = state
      void state.refresh()
      state.visible.value = true
      return state
    }

    it('ignores routes without a permix rule', async () => {
      setup({ userId: null, beta: false })
      await expect(middleware({ meta: {} })).resolves.toBeUndefined()
    })

    it('allows a passing check', async () => {
      setup({ userId: 'alice', beta: false })
      await expect(
        middleware({ meta: { permix: 'post.create' } })
      ).resolves.toBeUndefined()
    })

    it('aborts with 403 when a check fails', async () => {
      setup({ userId: null, beta: false })
      const result = await middleware({ meta: { permix: 'post.create' } })
      expect(result.aborted).toMatchObject({ statusCode: 403 })
    })

    it('checks named instances and redirects when asked', async () => {
      setup({ userId: 'alice', beta: false })
      const result = await middleware({
        meta: {
          permix: { instance: 'flags', path: 'beta.enabled', redirect: '/' },
        },
      })
      expect(result).toStrictEqual({ redirect: '/' })
    })

    it('denies when the context failed to load', async () => {
      createNuxtApp()
      const state = createPermixAppState(async () => {
        throw new Error('offline')
      })
      nuxt.app._permix = state
      void state.refresh().catch(() => {})

      const result = await middleware({ meta: { permix: 'post.create' } })
      expect(result.aborted).toMatchObject({ statusCode: 403 })
    })
  })
})
