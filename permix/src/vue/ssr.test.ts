// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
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

  it('should not leave listeners on a shared instance after server renders', async () => {
    const permix = createPermix<{ post: ['read'] }>()
    const subscribe = vi.spyOn(permix, 'subscribe')

    await Promise.all(
      [1, 2, 3].map(() =>
        renderToString(
          createSSRApp({
            render: () => h(PermixProvider, { permix }, () => 'x'),
          })
        )
      )
    )

    expect(subscribe).not.toHaveBeenCalled()
  })
})
