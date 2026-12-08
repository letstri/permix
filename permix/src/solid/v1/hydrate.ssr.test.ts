import { createComponent } from 'solid-js-v1'
import { isServer, renderToString } from 'solid-js-v1/web'
import { describe, expect, it, vi } from 'vitest'

import { createComponents, PermixHydrate, PermixProvider, usePermix } from '.'
import type { DehydratedState, ValidateDefinition } from '../../core'
import { createPermix } from '../../core'

// Runs in Node without the Solid compiler, like a consumer importing the
// published build. Catches adapter code that only works after a JSX transform.

type Definition = ValidateDefinition<{ post: ['create', 'read'] }>

function renderApp(
  permix: ReturnType<typeof createPermix<Definition>>,
  state: DehydratedState<Definition>
) {
  const { Check } = createComponents(permix)

  const Status = () => {
    const { check, isReady } = usePermix(permix)
    return `${check('post.create')}:${check('post.read')}:${isReady()}`
  }

  return renderToString(() =>
    createComponent(PermixProvider, {
      permix,
      get children() {
        return createComponent(PermixHydrate, {
          state,
          get children() {
            return [
              createComponent(Status, {}),
              '|',
              createComponent(Check, {
                path: 'post.create' as const,
                children: 'can-create',
                otherwise: 'cannot-create',
              }),
              '|',
              createComponent(Check, {
                path: 'post.read' as const,
                reverse: true,
                children: 'cannot-read',
              }),
            ]
          },
        })
      },
    })
  )
}

describe('permix solid v1 ssr', () => {
  it('runs on the server build', () => {
    expect(isServer).toBe(true)
  })

  it('renders hydrated rules on the server', () => {
    const permix = createPermix<Definition>()
    const html = renderApp(permix, { post: { create: true, read: false } })

    expect(html).toContain('true:false:false')
    expect(html).toContain('can-create')
    expect(html).toContain('cannot-read')
  })

  it('renders `state` even when the provider instance is set up', () => {
    // The browser's hydration pass renders `state` too, then `setup()` rules.
    const permix = createPermix<Definition>({
      post: { create: false, read: true },
    })
    const html = renderApp(permix, { post: { create: true, read: false } })

    expect(html).toContain('true:false:false')
    expect(html).toContain('can-create')
  })

  it('keeps each render isolated from the module-level instance', () => {
    const permix = createPermix<Definition>()

    expect(
      renderApp(permix, { post: { create: true, read: false } })
    ).toContain('can-create')
    expect(
      renderApp(permix, { post: { create: false, read: false } })
    ).toContain('cannot-create')
    expect(permix.getRules()).toBeNull()
  })

  it('does not subscribe to the shared instance on the server', () => {
    const permix = createPermix<Definition>()
    const subscribe = vi.spyOn(permix, 'subscribe')

    renderApp(permix, { post: { create: true, read: false } })
    renderApp(permix, { post: { create: true, read: false } })

    expect(subscribe).not.toHaveBeenCalled()
  })
})
