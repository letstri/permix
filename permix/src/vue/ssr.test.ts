// @vitest-environment node
import { describe, expect, it } from 'vitest'
import type { Component } from 'vue'
import { createSSRApp, h } from 'vue'
import { renderToString } from 'vue/server-renderer'

import { createPermix } from '../core'
import { createComponents, PermixHydrate, PermixProvider } from './index'

describe('permix vue ssr', () => {
  it('should hydrate a render-local instance on the server', async () => {
    const permix = createPermix<{ post: ['read'] }>()
    const { Check } = createComponents(permix)

    const render = (read: boolean) =>
      renderToString(
        createSSRApp({
          render: () =>
            h(PermixProvider, { permix }, () =>
              h(PermixHydrate, { state: { post: { read } } }, () =>
                h(
                  Check as Component,
                  { path: 'post.read' },
                  {
                    default: () => 'allowed',
                    otherwise: () => 'denied',
                  }
                )
              )
            ),
        })
      )

    await expect(render(true)).resolves.toContain('allowed')
    await expect(render(false)).resolves.toContain('denied')
    expect(permix.getRules()).toBeNull()
  })
})
