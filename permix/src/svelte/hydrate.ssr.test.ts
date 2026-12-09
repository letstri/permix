import { render } from 'svelte/server'
import { describe, expect, it } from 'vitest'

import { createPermix } from '../core'
import HydrateApp from './__fixtures__/HydrateApp.svelte'

describe('permix svelte ssr', () => {
  it('should hydrate a render-local instance on the server', () => {
    const permix = createPermix<{ post: ['create', 'read'] }>()

    const html = (create: boolean) =>
      render(HydrateApp, {
        props: { permix, state: { post: { create, read: false } } },
      }).body

    expect(html(true)).toContain('<div data-testid="create">true</div>')
    expect(html(false)).toContain('<div data-testid="create">false</div>')
    expect(permix.getRules()).toBeNull()
  })

  it('renders `state` even when the provider instance is set up', () => {
    const permix = createPermix<{ post: ['create', 'read'] }>({
      post: { create: false, read: false },
    })

    const { body } = render(HydrateApp, {
      props: { permix, state: { post: { create: true, read: false } } },
    })

    expect(body).toContain('<div data-testid="create">true</div>')
  })
})
