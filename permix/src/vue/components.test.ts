import { mount } from '@vue/test-utils'
import { describe, expect, expectTypeOf, it, onTestFinished, vi } from 'vitest'
import type { Ref } from 'vue'
import { createSSRApp, defineComponent, h, nextTick, shallowRef } from 'vue'
import { renderToString } from 'vue/server-renderer'

import type { DehydratedState, ValidateDefinition } from '../core'
import { createPermix, PermixRuleNotDefinedError } from '../core'
import type { CheckProps } from './components'
import { createComponents, PermixHydrate, PermixProvider } from './components'
import { usePermix } from './composables'
import { mountWithPermix } from './test-utils'

describe('components', () => {
  it('should check hydration', () => {
    const permixServer = createPermix<{
      post: ['create', 'read']
    }>()

    permixServer.setup({
      post: {
        create: true,
        read: false,
      },
    })

    const dehydrated = permixServer.dehydrate()

    const permixClient = createPermix<{
      post: ['create', 'read']
    }>()

    const TestComponent = {
      template: "<div>{{ check('post.create') }}</div>",
      setup() {
        const { check } = usePermix(permixClient)
        return { check }
      },
    }

    const wrapper = mount({
      template: `
        <PermixProvider :permix="permix">
          <PermixHydrate :state="dehydrated">
            <TestComponent />
          </PermixHydrate>
        </PermixProvider>
      `,
      components: { PermixProvider, PermixHydrate, TestComponent },
      setup() {
        return { permix: permixClient, dehydrated }
      },
    })

    expect(wrapper.text()).toBe('true')
  })

  it('uses dehydrated rules on the first render', () => {
    const permixServer = createPermix<{
      post: ['create', 'read']
    }>()

    permixServer.setup({
      post: {
        create: true,
        read: false,
      },
    })

    const dehydrated = permixServer.dehydrate()
    const permixClient = createPermix<{
      post: ['create', 'read']
    }>()

    const TestComponent = {
      template: "<div>{{ check('post.create') }}:{{ isReady }}</div>",
      setup() {
        const { check, isReady } = usePermix(permixClient)
        return { check, isReady }
      },
    }

    const wrapper = mount({
      template: `
        <PermixProvider :permix="permix">
          <PermixHydrate :state="dehydrated">
            <TestComponent />
          </PermixHydrate>
        </PermixProvider>
      `,
      components: { PermixProvider, PermixHydrate, TestComponent },
      setup() {
        return { permix: permixClient, dehydrated }
      },
    })

    expect(wrapper.text()).toBe('true:false')
  })

  it('re-hydrates on a new state only until setup() runs', async () => {
    const permix = createPermix<{
      post: [{ name: 'edit'; type: { authorId: string } }]
    }>()
    const state = shallowRef({ post: { edit: false } })

    const TestComponent = {
      template:
        "<div>{{ check('post.edit', { authorId: '1' }) }}:{{ check('post.edit', { authorId: '2' }) }}</div>",
      setup() {
        const { check } = usePermix(permix)
        return { check }
      },
    }

    const wrapper = mount({
      template: `
        <PermixProvider :permix="permix">
          <PermixHydrate :state="state">
            <TestComponent />
          </PermixHydrate>
        </PermixProvider>
      `,
      components: { PermixProvider, PermixHydrate, TestComponent },
      setup() {
        return { permix, state }
      },
    })

    expect(wrapper.text()).toBe('false:false')

    state.value = { post: { edit: true } }
    await nextTick()
    expect(wrapper.text()).toBe('true:true')

    permix.setup({ post: { edit: (post) => post?.authorId === '1' } })
    await nextTick()
    expect(wrapper.text()).toBe('true:false')

    state.value = { post: { edit: true } }
    await nextTick()
    expect(wrapper.text()).toBe('true:false')
    expect(permix.check('post.edit', { authorId: '2' })).toBe(false)
  })

  it('hydrates with the server state, then switches to the rules from setup()', async () => {
    type Definition = ValidateDefinition<{ post: ['create'] }>
    const Probe = defineComponent(() => {
      const { check } = usePermix(createPermix<Definition>())
      return () => h('span', String(check('post.create')))
    })
    const App = (
      permix: ReturnType<typeof createPermix<Definition>>,
      state: Ref<DehydratedState<Definition>>
    ) =>
      createSSRApp({
        render: () =>
          h(PermixProvider, { permix }, () =>
            h(PermixHydrate, { state: state.value }, () => h(Probe))
          ),
      })

    // Server: a render-local instance renders `state`, whatever the
    // provider's instance holds.
    vi.stubGlobal('window', undefined)
    let html: string
    try {
      html = await renderToString(
        App(
          createPermix<Definition>({ post: { create: false } }),
          shallowRef({ post: { create: true } })
        )
      )
    } finally {
      vi.unstubAllGlobals()
    }
    expect(html).toContain('<span>true</span>')

    // Browser: the instance is set up before hydration.
    const permix = createPermix<Definition>()
    permix.setup({ post: { create: false } })
    const container = document.createElement('div')
    container.innerHTML = html
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    onTestFinished(() => {
      warn.mockRestore()
      error.mockRestore()
    })

    const state = shallowRef<DehydratedState<Definition>>({
      post: { create: true },
    })
    const app = App(permix, state)
    app.mount(container)
    onTestFinished(() => {
      app.unmount()
    })

    // The hydration pass matched the server markup.
    expect(warn).not.toHaveBeenCalled()
    expect(error).not.toHaveBeenCalled()

    // Then `setup()` won, also over later `state` updates.
    await nextTick()
    expect(container.textContent).toBe('false')
    state.value = { post: { create: true } }
    await nextTick()
    expect(container.textContent).toBe('false')
    expect(permix.getRules()).toStrictEqual({ post: { create: false } })
  })

  it('hydrates a swapped provider instance when `state` is unchanged', async () => {
    type Definition = ValidateDefinition<{ post: ['create'] }>
    const first = createPermix<Definition>()
    const current = shallowRef(first)

    const TestComponent = {
      template: "<div>{{ check('post.create') }}</div>",
      setup() {
        const { check } = usePermix(first)
        return { check }
      },
    }

    const wrapper = mount({
      template: `
        <PermixProvider :permix="permix">
          <PermixHydrate :state="state">
            <TestComponent />
          </PermixHydrate>
        </PermixProvider>
      `,
      components: { PermixProvider, PermixHydrate, TestComponent },
      setup() {
        return { permix: current, state: { post: { create: true } } }
      },
    })

    expect(wrapper.text()).toBe('true')

    const second = createPermix<Definition>()
    current.value = second
    await nextTick()

    expect(second.getRules()).toStrictEqual({ post: { create: true } })
    expect(wrapper.text()).toBe('true')
  })

  it('should work with Check component', () => {
    const permix = createPermix<{
      post: ['create']
    }>()

    permix.setup({
      post: {
        create: true,
      },
    })

    const text = 'Post can be created'

    const { Check } = createComponents(permix)

    const TestPost = {
      template: `
        <Check path="post.create">
          <div>{{ text }}</div>
        </Check>
      `,
      components: { Check },
      setup() {
        return { text }
      },
    }

    const wrapper = mountWithPermix(TestPost, permix)

    expect(wrapper.text()).toContain(text)
  })

  it('should work with Check component and data', () => {
    const permix = createPermix<{
      post: [{ name: 'edit'; type: { authorId: string } }]
    }>()

    permix.setup({
      post: {
        edit: (post) => post?.authorId === '1',
      },
    })

    const canText = 'Post can be created'
    const cannotText = 'Post cannot be created'

    const { Check } = createComponents(permix)

    const TestPost1 = {
      template: `
        <Check path="post.edit" :data="{ authorId: '1' }">
          <div data-testid="post-can-be-created">{{ text }}</div>
        </Check>
      `,
      components: { Check },
      setup() {
        return { text: canText }
      },
    }

    const wrapper1 = mountWithPermix(TestPost1, permix)

    expect(wrapper1.html()).toContain(canText)

    const TestPost2 = {
      template: `
        <Check path="post.edit" :data="{ authorId: '2' }">
          <div data-testid="post-can-be-created">{{ canText }}</div>
          <template #otherwise>
            <div data-testid="otherwise">{{ cannotText }}</div>
          </template>
        </Check>
      `,
      components: { Check },
      setup() {
        return { canText, cannotText }
      },
    }

    const wrapper2 = mountWithPermix(TestPost2, permix)

    expect(wrapper2.html()).not.toContain(canText)
    expect(wrapper2.html()).toContain(cannotText)
  })

  it('should work with Check component and DOM rerender', async () => {
    const permix = createPermix<{
      post: ['read']
    }>()

    permix.setup({
      post: {
        read: false,
      },
    })

    const text = 'Post can be read'

    const { Check } = createComponents(permix)

    const TestComponent = {
      template: `
        <Check path="post.read">
          <span data-testid="read">{{ text }}</span>
        </Check>
      `,
      components: { Check },
      setup() {
        return { text }
      },
    }

    const wrapper = mountWithPermix(TestComponent, permix)

    expect(wrapper.html()).not.toContain(text)

    permix.setup({
      post: {
        read: true,
      },
    })

    await wrapper.vm.$nextTick()
    expect(wrapper.html()).toContain(text)
  })

  it('should work with reverse prop', async () => {
    const permix = createPermix<{
      post: ['create']
    }>()

    permix.setup({
      post: {
        create: true,
      },
    })

    const defaultText = 'Default slot'
    const otherwiseText = 'Otherwise slot'

    const { Check } = createComponents(permix)

    const TestComponent = {
      template: `
        <Check path="post.create" reverse>
          <div>{{ defaultText }}</div>
          <template #otherwise>
            <div>{{ otherwiseText }}</div>
          </template>
        </Check>
      `,
      components: { Check },
      setup() {
        return { defaultText, otherwiseText }
      },
    }

    const wrapper = mountWithPermix(TestComponent, permix)

    expect(wrapper.html()).not.toContain(defaultText)
    expect(wrapper.html()).toContain(otherwiseText)

    // Update permission to false
    permix.setup({
      post: {
        create: false,
      },
    })

    await wrapper.vm.$nextTick()

    expect(wrapper.html()).toContain(defaultText)
    expect(wrapper.html()).not.toContain(otherwiseText)
  })

  it("shouldn't accept invalid props", () => {
    const permix = createPermix<{
      post: ['create']
    }>()

    permix.setup({
      post: {
        create: true,
      },
    })

    const { Check } = createComponents(permix)

    const TestEntityComponent = {
      template: `
        <Check path="not-exist">
          <div>Entity prop</div>
        </Check>
      `,
      components: { Check },
    }

    const TestActionComponent = {
      template: `
        <Check path="post.not-exist">
          <div>Action prop</div>
        </Check>
      `,
      components: { Check },
    }

    expect(() => mountWithPermix(TestEntityComponent, permix)).toThrow(
      PermixRuleNotDefinedError
    )
    expect(() => mountWithPermix(TestActionComponent, permix)).toThrow(
      PermixRuleNotDefinedError
    )
  })

  it('types data from the action at the path', () => {
    const { Check } =
      createComponents(
        createPermix<{
          post: [
            'read',
            { name: 'edit'; type: { authorId: string } },
            { name: 'delete'; type: { authorId: string }; required: true },
          ]
        }>()
      )

    // Type-only: never called.
    function TypeOnly(context: Parameters<typeof Check>[1]) {
      Check({ path: 'post.read' }, context)
      // @ts-expect-error no `type`: `data` is not allowed
      Check({ path: 'post.read', data: { authorId: '1' } }, context)
      Check({ path: 'post.edit' }, context)
      Check({ path: 'post.edit', data: { authorId: '1' } }, context)
      // @ts-expect-error wrong `data` type
      Check({ path: 'post.edit', data: { id: 1 } }, context)
      Check({ path: 'post.delete', data: { authorId: '1' } }, context)
      // @ts-expect-error `required: true`: `data` is required
      Check({ path: 'post.delete' }, context)
      Check({ path: 'post.~any' }, context)
      Check({ path: '~all', reverse: true }, context)
      // @ts-expect-error `~any`/`~all` take no `data`
      Check({ path: '~any', data: { authorId: '1' } }, context)
      // @ts-expect-error not a path
      Check({ path: 'post.nope' }, context)
      // @ts-expect-error the `path` prop is a string, not a callback
      Check({ path: () => true }, context)
    }
    expectTypeOf(TypeOnly).toBeFunction()
  })

  it('keeps `data` tied to each path in `CheckProps` with the default `P`', () => {
    type D = ValidateDefinition<{
      post: ['read', { name: 'delete'; type: { id: string }; required: true }]
    }>

    type OnlyRequired = ValidateDefinition<{
      post: [{ name: 'delete'; type: { id: string }; required: true }]
    }>

    const any: CheckProps<OnlyRequired> = { path: '~any' }
    const all: CheckProps<D> = { path: 'post.~all', reverse: true }
    const read: CheckProps<D> = { path: 'post.read' }
    const remove: CheckProps<D> = { path: 'post.delete', data: { id: '1' } }
    // @ts-expect-error `required: true`: `data` is required
    const missing: CheckProps<D> = { path: 'post.delete' }
    // @ts-expect-error `~any` takes no `data`
    const extra: CheckProps<D> = { path: '~any', data: { id: '1' } }
    // @ts-expect-error `post.read` takes no `data`
    const readData: CheckProps<D> = { path: 'post.read', data: { id: '1' } }

    expectTypeOf([any, all, read, remove, missing, extra, readData]).toBeArray()
  })
})
