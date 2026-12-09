import { render } from '@solidjs/testing-library'
import { flush } from 'solid-js'
import { describe, expect, it, vi } from 'vitest'

import type { ValidateDefinition } from '../core'
import { createPermix } from '../core'
import { PermixHydrate, PermixProvider } from './components'
import { usePermix } from './hooks'
import '@testing-library/jest-dom/vitest'

// A real hydration needs a server build; fake the hydration pass instead.
const hydration = vi.hoisted(() => ({ active: false }))
vi.mock('solid-js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('solid-js')>()),
  isHydrating: () => hydration.active,
}))

type Definition = ValidateDefinition<{ post: ['create'] }>

function renderApp(permix: ReturnType<typeof createPermix<Definition>>) {
  const rendered: string[] = []
  const Probe = () => {
    const { check } = usePermix(permix)
    return (
      <div>
        {(() => {
          const value = String(check('post.create'))
          rendered.push(value)
          return value
        })()}
      </div>
    )
  }

  const result = render(() => (
    <PermixProvider permix={permix}>
      <PermixHydrate<Definition> state={{ post: { create: true } }}>
        <Probe />
      </PermixHydrate>
    </PermixProvider>
  ))

  return { ...result, rendered }
}

describe('PermixHydrate with an instance set up before hydration', () => {
  it('renders `state` while hydrating, like the server, then setup() rules', async () => {
    const permix = createPermix<Definition>({ post: { create: false } })

    hydration.active = true
    let app: ReturnType<typeof renderApp>
    try {
      app = renderApp(permix)
    } finally {
      hydration.active = false
    }

    // The server renders `state` (see hydrate.ssr.test.ts).
    expect(app.rendered[0]).toBe('true')

    await Promise.resolve()
    flush()
    expect(app.container.firstChild).toHaveTextContent('false')
    expect(permix.getRules()).toStrictEqual({ post: { create: false } })
  })

  it('renders the setup() rules right away in client-only renders', () => {
    const permix = createPermix<Definition>({ post: { create: false } })

    const { container, rendered } = renderApp(permix)

    expect(rendered[0]).toBe('false')
    expect(container.firstChild).toHaveTextContent('false')
  })
})
