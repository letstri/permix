// @vitest-environment node
import { renderToString } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { createPermix } from '../core'
import { createComponents, PermixHydrate, PermixProvider } from './index'

describe('permix react ssr', () => {
  it('should hydrate a render-local instance on the server', () => {
    const permix = createPermix<{ post: ['read'] }>()
    const { Check } = createComponents(permix)

    const render = (read: boolean) =>
      renderToString(
        <PermixProvider permix={permix}>
          <PermixHydrate state={{ post: { read } }}>
            <Check path="post.read" otherwise="denied">
              allowed
            </Check>
          </PermixHydrate>
        </PermixProvider>
      )

    expect(render(true)).toBe('allowed')
    expect(render(false)).toBe('denied')
    expect(permix.getRules()).toBeNull()
  })

  it('renders `state` even when the provider instance is set up', () => {
    // The browser's hydration pass renders `state` too, then `setup()` rules.
    const permix = createPermix<{ post: ['read'] }>({ post: { read: false } })
    const { Check } = createComponents(permix)

    const html = renderToString(
      <PermixProvider permix={permix}>
        <PermixHydrate state={{ post: { read: true } }}>
          <Check path="post.read" otherwise="denied">
            allowed
          </Check>
        </PermixHydrate>
      </PermixProvider>
    )

    expect(html).toBe('allowed')
  })
})
