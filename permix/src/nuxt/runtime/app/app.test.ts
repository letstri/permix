/** @vitest-environment node */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSSRApp, defineComponent, h, reactive } from 'vue'
import { renderToString } from 'vue/server-renderer'

const nuxt = vi.hoisted(() => ({
  app: null as any,
  event: null as any,
  url: new URL('http://localhost/'),
  routeRules: {} as Record<string, any>,
  shownError: undefined as unknown,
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
    useRuntimeConfig: () => ({ app: { baseURL: '/base/' } }),
    getRouteRules: () => nuxt.routeRules,
    navigateTo: (to: string) => ({ redirect: to }),
    showError: (error: unknown) => {
      nuxt.shownError = error
    },
    // Like Nuxt: throws the error, and shows it right away when fatal.
    abortNavigation: (error?: any) => {
      if (!error) {
        return false
      }
      if (error.fatal) {
        nuxt.shownError = error
      }
      throw error
    },
    createError: (input: object) =>
      Object.assign(new Error('Forbidden'), input),
  }
})

vi.mock('#permix/config', () => ({ endpoint: '/_permix' }))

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
const { resolveEndpointURL, setupOnServer } = await import('./setup')
const { evaluatePageGuard } = await import('./guard')
const { default: middleware } = await import('./middleware')
const { usePermix, refreshPermix } = await import('./composables')
const { PermixCheck } = await import('./components')
const { createPermixAppState } = await import('./state')

function createNuxtApp(payload: Record<string, any> = {}) {
  const hooks = new Map<string, () => void>()
  nuxt.app = {
    payload: { serverRendered: true, ...payload },
    isHydrating: false,
    $router: { currentRoute: { value: { path: '/', meta: {} as any } } },
    runWithContext: (fn: () => unknown) => fn(),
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
    nuxt.shownError = undefined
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

    it('denies every check when a refresh fails after a context was applied', async () => {
      let fail = false
      const state = createPermixAppState(async () => {
        if (fail) {
          throw new Error('offline')
        }
        return { userId: 'alice', beta: true }
      })

      await state.refresh()
      expect(state.instances.default.check('post.create')).toBe(true)

      fail = true
      await expect(state.refresh()).rejects.toThrow('offline')

      expect(state.instances.default.check('post.create')).toBe(false)
      expect(
        (state.instances.default.check as (...args: unknown[]) => boolean)(
          'post.update',
          { authorId: 'alice' }
        )
      ).toBe(false)
      expect(state.instances.flags.check('beta.enabled')).toBe(false)
      expect(state.version.value).toBe(2)
    })

    it('sets `error` when loading fails and clears it on the next load', async () => {
      let fail = true
      const state = createPermixAppState(async () => {
        if (fail) {
          throw new Error('offline')
        }
        return { userId: 'alice', beta: true }
      })

      await expect(state.refresh()).rejects.toThrow('offline')
      expect(state.error.value).toMatchObject({ message: 'offline' })

      fail = false
      await state.refresh()
      expect(state.error.value).toBeNull()
      expect(state.instances.default.check('post.create')).toBe(true)
    })

    it('wraps a non-Error failure', () => {
      const state = createPermixAppState(async () => null)
      state.fail('nope')
      expect(state.error.value).toBeInstanceOf(Error)
      expect(state.error.value?.cause).toBe('nope')
    })

    it('keeps the instances untouched when the rules throw', () => {
      const state = createPermixAppState(async () => null)
      state.apply({ userId: 'alice', beta: true })

      expect(() => {
        state.apply(undefined)
      }).toThrow(TypeError)

      expect(state.instances.default.check('post.create')).toBe(true)
      expect(state.instances.flags.check('beta.enabled')).toBe(true)
    })
  })

  describe('permix/nuxt plugin on the server', () => {
    function createEvent(context: unknown, routeRules?: object) {
      return {
        context: {
          $permix: {
            tryContext: vi.fn(
              async (): Promise<{ context: unknown } | undefined> => ({
                context,
              })
            ),
          },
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
        expect(event.context.$permix.tryContext).not.toHaveBeenCalled()
        expect(state.shared).toBe(true)
        expect(app._permix.visible.value).toBe(false)
      }
    )

    it('fails closed instead of failing the page when the context throws', async () => {
      const { app } = createNuxtApp()
      const event = createEvent(null)
      // `tryContext()` logs the resolver's error and resolves `undefined`.
      event.context.$permix.tryContext.mockResolvedValueOnce(undefined)
      const state = createPermixAppState(async () => null)
      app._permix = state

      await expect(
        setupOnServer(app, state, { event, path: '/', prerender: false })
      ).resolves.toBeUndefined()

      expect(app.payload.permix).toBeNull()
      expect(state.error.value).toBeInstanceOf(Error)
      // Hidden until the browser retried, so the SSR markup matches.
      expect(usePermix().error.value).toBeNull()
      expect(usePermix().isReady.value).toBe(false)
      expect(state.shared).toBe(false)
      // A protected page gets a 403 on the server…
      await expect(
        evaluatePageGuard(state, 'post.create', {
          server: true,
          dev: false,
          path: '/',
        })
      ).resolves.toMatchObject({ path: 'post.create' })
    })

    it('fails closed when the rules throw for the context', async () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => {})
      const { app } = createNuxtApp()
      const state = createPermixAppState(async () => null)

      await setupOnServer(app, state, {
        event: createEvent(undefined),
        path: '/',
        prerender: false,
      })

      expect(app.payload.permix).toBeNull()
      expect(state.instances.default.isReady()).toBe(false)
      expect(state.error.value).toBeInstanceOf(TypeError)
      expect(error).toHaveBeenCalledOnce()
      await expect(state.resolved).resolves.toBeUndefined()
      error.mockRestore()
    })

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

    it('denies and exposes `error` when the endpoint answers denied', async () => {
      fetchMock.mockResolvedValueOnce({ denied: true })
      const error = vi.spyOn(console, 'error').mockImplementation(() => {})
      const { app } = createNuxtApp({ permix: null })

      await plugin.setup(app)
      await flush()

      const { check, isReady, error: loadError } = usePermix()
      expect(isReady.value).toBe(true)
      expect(loadError.value?.message).toMatch(/server failed to resolve/)
      expect(check('post.create')).toBe(false)
      expect(error).toHaveBeenCalledOnce()
      error.mockRestore()

      // A successful refresh clears it.
      await refreshPermix()
      expect(loadError.value).toBeNull()
      expect(check('post.create')).toBe(true)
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

    it('denies negated callback checks while `error` is set', async () => {
      const { app } = createNuxtApp()
      let fail = false
      const state = createPermixAppState(async () => {
        if (fail) {
          throw new Error('offline')
        }
        return { userId: 'alice', beta: true }
      })
      app._permix = state
      state.visible.value = true
      await state.refresh()

      const { check: typedCheck, error } = usePermix()
      // The instance registry is generated per app; untyped here.
      const check = typedCheck as (...args: unknown[]) => boolean
      const notCreate = (c: (path: string) => boolean) => !c('post.create')
      expect(check(notCreate)).toBe(false)

      fail = true
      await expect(refreshPermix()).rejects.toThrow('offline')

      expect(error.value).toMatchObject({ message: 'offline' })
      // The leaves are `false` now, so the negation alone would allow.
      expect(
        (state.instances.default.check as (...args: unknown[]) => boolean)(
          notCreate
        )
      ).toBe(true)
      expect(check(notCreate)).toBe(false)
      expect(check('post.create')).toBe(false)
    })
  })

  describe('PermixCheck', () => {
    it('follows changes of the `instance` prop', () => {
      createNuxtApp()
      const state = createPermixAppState(async () => null)
      nuxt.app._permix = state
      state.apply({ userId: null, beta: true })
      state.visible.value = true

      const props = reactive({
        path: 'beta.enabled',
        data: undefined,
        instance: 'default',
        reverse: false,
      })
      const render = (PermixCheck as any).setup(props, {
        slots: { default: () => 'on', otherwise: () => 'off' },
      })

      // `beta.enabled` is not a path of `default`: denied, never thrown.
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      expect(render()).toBe('off')
      expect(warn).toHaveBeenCalledOnce()
      warn.mockRestore()
      props.instance = 'flags'
      expect(render()).toBe('on')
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

    it('aborts with a fatal 403 when a check fails', async () => {
      setup({ userId: null, beta: false })
      // Fatal, so Nuxt shows the error page on client-side navigation too
      // instead of silently cancelling it.
      await expect(
        middleware({ meta: { permix: 'post.create' } })
      ).rejects.toMatchObject({ statusCode: 403, fatal: true })
      expect(nuxt.shownError).toMatchObject({ statusCode: 403 })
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

      await expect(
        middleware({ meta: { permix: 'post.create' } })
      ).rejects.toMatchObject({ statusCode: 403 })
    })
  })

  describe('page guard on the server', () => {
    it('leaves shared pages to the browser and warns in dev', async () => {
      createNuxtApp()
      const state = createPermixAppState(async () => null)
      state.shared = true
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

      await expect(
        evaluatePageGuard(state, 'post.create', {
          server: true,
          dev: true,
          path: '/cached',
        })
      ).resolves.toBeUndefined()
      await evaluatePageGuard(state, 'post.create', {
        server: true,
        dev: true,
        path: '/cached',
      })

      expect(warn).toHaveBeenCalledOnce()
      warn.mockRestore()
    })

    it('enforces rules on per-user server renders', async () => {
      createNuxtApp()
      const state = createPermixAppState(async () => null)
      state.apply({ userId: null, beta: false })

      await expect(
        evaluatePageGuard(state, 'post.create', {
          server: true,
          dev: false,
          path: '/',
        })
      ).resolves.toMatchObject({ path: 'post.create', instance: 'default' })
    })
  })

  describe('refreshPermix', () => {
    it('applies only the latest of concurrent refreshes', async () => {
      createNuxtApp()
      const responses: ((value: unknown) => void)[] = []
      const state = createPermixAppState(
        () => new Promise((resolve) => responses.push(resolve))
      )

      const first = state.refresh()
      const second = state.refresh()
      responses[1]?.({ userId: 'alice', beta: false })
      await second
      responses[0]?.({ userId: null, beta: false })
      await first

      expect(state.instances.default.check('post.create')).toBe(true)
    })

    it('re-checks the current page and redirects', async () => {
      const { app } = createNuxtApp()
      const state = createPermixAppState(async () => ({
        userId: null,
        beta: false,
      }))
      app._permix = state
      state.visible.value = true
      app.$router.currentRoute.value.meta = {
        permix: { path: 'post.create', redirect: '/login' },
      }
      const navigate = vi.spyOn(app, 'runWithContext')

      await refreshPermix()

      expect(navigate.mock.results[0]?.value).toStrictEqual({
        redirect: '/login',
      })
    })

    it('shows a 403 when the current page is no longer allowed', async () => {
      const { app } = createNuxtApp()
      app._permix = createPermixAppState(async () => ({
        userId: null,
        beta: false,
      }))
      app.$router.currentRoute.value.meta = { permix: 'post.create' }

      await refreshPermix()

      expect(nuxt.shownError).toMatchObject({ statusCode: 403 })
    })

    it('denies and re-checks the page when the refresh fails', async () => {
      const { app } = createNuxtApp()
      let fail = false
      const state = createPermixAppState(async () => {
        if (fail) {
          throw new Error('offline')
        }
        return { userId: 'alice', beta: false }
      })
      app._permix = state
      state.visible.value = true
      await state.refresh()
      app.$router.currentRoute.value.meta = { permix: 'post.create' }

      fail = true
      await expect(refreshPermix()).rejects.toThrow('offline')

      expect(nuxt.shownError).toMatchObject({ statusCode: 403 })
    })

    it('re-checks the page against the latest of overlapping refreshes', async () => {
      const { app } = createNuxtApp()
      const responses: ((value: unknown) => void)[] = []
      const state = createPermixAppState(
        () => new Promise((resolve) => responses.push(resolve))
      )
      app._permix = state
      state.visible.value = true
      app.$router.currentRoute.value.meta = { permix: 'post.create' }

      const first = refreshPermix()
      const second = state.refresh()
      responses[0]?.({ userId: 'alice', beta: false })
      await flush()

      // The first response is stale: nothing is decided yet.
      expect(nuxt.shownError).toBeUndefined()

      responses[1]?.({ userId: null, beta: false })
      await Promise.all([first, second])

      expect(nuxt.shownError).toMatchObject({ statusCode: 403 })
    })

    it('makes the route middleware wait for an in-flight refresh', async () => {
      createNuxtApp()
      const responses: ((value: unknown) => void)[] = []
      const state = createPermixAppState(
        () => new Promise((resolve) => responses.push(resolve))
      )
      nuxt.app._permix = state
      state.visible.value = true
      state.apply({ userId: 'alice', beta: false })

      void state.refresh()
      const result = middleware({ path: '/', meta: { permix: 'post.create' } })
      responses[0]?.({ userId: null, beta: false })

      await expect(result).rejects.toMatchObject({ statusCode: 403 })
    })

    it('keeps the page when it is still allowed', async () => {
      const { app } = createNuxtApp()
      app._permix = createPermixAppState(async () => ({
        userId: 'alice',
        beta: false,
      }))
      app.$router.currentRoute.value.meta = { permix: 'post.create' }

      await refreshPermix()

      expect(nuxt.shownError).toBeUndefined()
    })
  })

  it('builds the endpoint URL from any baseURL', () => {
    expect(resolveEndpointURL('/', '/_permix')).toBe('/_permix')
    expect(resolveEndpointURL('/base/', '/_permix')).toBe('/base/_permix')
    expect(resolveEndpointURL('/base', '_permix')).toBe('/base/_permix')
    expect(resolveEndpointURL('./', '/_permix')).toBe('/_permix')
  })
})
