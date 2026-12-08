import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import { defineComponent, h, nextTick, shallowRef } from 'vue'

import { createPermix } from '../core'
import { PermixProvider } from './components'
import { usePermix } from './composables'

describe('permix vue provider', () => {
  it('should throw an error if permix instance is not provided', () => {
    expect(() => {
      mount(PermixProvider, {
        props: {
          // @ts-expect-error - intentionally passing undefined
          permix: undefined,
        },
      })
    }).toThrow(
      '[Permix]: Looks like you forgot to provide the permix instance to PermixProvider'
    )
  })

  it('should not throw an error when permix instance is provided', () => {
    const permix = createPermix<{ post: ['read'] }>()

    expect(() => {
      mount({
        components: { PermixProvider },
        template: '<PermixProvider :permix="permix"><div /></PermixProvider>',
        setup: () => ({ permix }),
      })
    }).not.toThrow()
  })

  it('should unsubscribe from the instance on unmount', () => {
    const permix = createPermix<{ post: ['read'] }>()
    const unsubscribed = vi.fn()
    const { subscribe } = permix
    permix.subscribe = (listener) => {
      const off = subscribe(listener)
      return () => {
        unsubscribed()
        off()
      }
    }

    const wrapper = mount(PermixProvider, { props: { permix } })
    expect(unsubscribed).not.toHaveBeenCalled()

    wrapper.unmount()
    expect(unsubscribed).toHaveBeenCalledOnce()
  })

  it('should follow a change of the permix prop', async () => {
    const first = createPermix<{ post: ['read'] }>({ post: { read: false } })
    const second = createPermix<{ post: ['read'] }>({ post: { read: true } })
    const current = shallowRef(first)

    const Consumer = defineComponent({
      setup() {
        const { check } = usePermix(first)
        return () => h('span', check('post.read') ? 'yes' : 'no')
      },
    })

    const wrapper = mount({
      setup: () => () =>
        h(PermixProvider, { permix: current.value }, () => h(Consumer)),
    })
    expect(wrapper.text()).toBe('no')

    current.value = second
    await nextTick()
    expect(wrapper.text()).toBe('yes')

    first.setup({ post: { read: true } })
    second.setup({ post: { read: false } })
    await nextTick()
    expect(wrapper.text()).toBe('no')
  })
})
