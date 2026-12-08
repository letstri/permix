import { createSignal } from 'solid-js-v1'
import { render, waitFor } from 'solid-testing-library-v1'
import { describe, expect, expectTypeOf, it } from 'vitest'

import type { ValidateDefinition } from '../../core'
import { createPermix, PermixRuleNotDefinedError } from '../../core'
import { createComponents, PermixHydrate, PermixProvider } from './components'
import { usePermix } from './hooks'
import '@testing-library/jest-dom/vitest'

describe('components', () => {
  it('should check hydration', async () => {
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

    const TestComponent = () => {
      const { check } = usePermix(permixClient)
      return <div>{check('post.create').toString()}</div>
    }

    const { container } = render(() => (
      <PermixProvider permix={permixClient}>
        <PermixHydrate state={dehydrated}>
          <TestComponent />
        </PermixHydrate>
      </PermixProvider>
    ))

    expect(container.firstChild).toHaveTextContent('true')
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

    const TestComponent = () => {
      const { check, isReady } = usePermix(permixClient)
      return (
        <div>
          {check('post.create').toString()}:{isReady().toString()}
        </div>
      )
    }

    const { container } = render(() => (
      <PermixProvider permix={permixClient}>
        <PermixHydrate state={dehydrated}>
          <TestComponent />
        </PermixHydrate>
      </PermixProvider>
    ))

    expect(container.firstChild).toHaveTextContent('true:false')
  })

  it('re-hydrates when the state changes', async () => {
    const permix = createPermix<{
      post: ['create']
    }>()
    const [state, setState] = createSignal({ post: { create: false } })

    const TestComponent = () => {
      const { check } = usePermix(permix)
      return <div>{check('post.create').toString()}</div>
    }

    const { container } = render(() => (
      <PermixProvider permix={permix}>
        <PermixHydrate state={state()}>
          <TestComponent />
        </PermixHydrate>
      </PermixProvider>
    ))

    expect(container.firstChild).toHaveTextContent('false')

    setState({ post: { create: true } })

    await waitFor(() => {
      expect(container.firstChild).toHaveTextContent('true')
    })
  })

  it('renders `state` first like the server, then the rules from setup()', () => {
    const permix = createPermix<{ post: ['create'] }>({
      post: { create: false },
    })
    const rendered: string[] = []

    const TestComponent = () => {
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

    const { container } = render(() => (
      <PermixProvider permix={permix}>
        <PermixHydrate state={{ post: { create: true } }}>
          <TestComponent />
        </PermixHydrate>
      </PermixProvider>
    ))

    // The first render uses `state`, like the server (see
    // hydrate.ssr.test.ts), so hydration matches its markup.
    expect(rendered[0]).toBe('true')
    expect(container.firstChild).toHaveTextContent('false')
    expect(permix.getRules()).toStrictEqual({ post: { create: false } })
  })

  it('ignores a new state once setup() has run', async () => {
    type Definition = ValidateDefinition<{
      post: [{ name: 'edit'; type: { authorId: string } }]
    }>
    const permix = createPermix<Definition>()
    const [state, setState] = createSignal({ post: { edit: true } })

    const TestComponent = () => {
      const { check } = usePermix(permix)
      return (
        <div>
          {String(check('post.edit', { authorId: '1' }))}:
          {String(check('post.edit', { authorId: '2' }))}
        </div>
      )
    }

    const { container } = render(() => (
      <PermixProvider permix={permix}>
        <PermixHydrate<Definition> state={state()}>
          <TestComponent />
        </PermixHydrate>
      </PermixProvider>
    ))

    expect(container.firstChild).toHaveTextContent('true:true')

    permix.setup({ post: { edit: (post) => post?.authorId === '1' } })

    await waitFor(() => {
      expect(container.firstChild).toHaveTextContent('true:false')
    })

    setState({ post: { edit: true } })

    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(container.firstChild).toHaveTextContent('true:false')
    expect(permix.check('post.edit', { authorId: '2' })).toBe(false)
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

    const TestPost = () => (
      <Check path="post.create">
        <div>{text}</div>
      </Check>
    )

    const { getByText } = render(() => (
      <PermixProvider permix={permix}>
        <TestPost />
      </PermixProvider>
    ))

    expect(getByText(text)).toBeInTheDocument()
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

    const TestPost1 = () => (
      <Check path="post.edit" data={{ authorId: '1' }}>
        <div data-testid="post-can-be-created">{canText}</div>
      </Check>
    )

    const { container: container1 } = render(() => (
      <PermixProvider permix={permix}>
        <TestPost1 />
      </PermixProvider>
    ))

    expect(container1.innerHTML).toContain(canText)

    const TestPost2 = () => (
      <Check
        path="post.edit"
        data={{ authorId: '2' }}
        otherwise={<div data-testid="otherwise">{cannotText}</div>}
      >
        <div data-testid="post-can-be-created">{canText}</div>
      </Check>
    )

    const { container: container2 } = render(() => (
      <PermixProvider permix={permix}>
        <TestPost2 />
      </PermixProvider>
    ))

    expect(container2.innerHTML).not.toContain(canText)
    expect(container2.innerHTML).toContain(cannotText)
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

    const TestComponent = () => (
      <Check path="post.read">
        <span data-testid="read">{text}</span>
      </Check>
    )

    const { container } = render(() => (
      <PermixProvider permix={permix}>
        <TestComponent />
      </PermixProvider>
    ))

    expect(container.innerHTML).not.toContain(text)

    permix.setup({
      post: {
        read: true,
      },
    })

    await waitFor(() => {
      expect(container.innerHTML).toContain(text)
    })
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

    const TestComponent = () => (
      <Check path="post.create" reverse otherwise={<div>{otherwiseText}</div>}>
        <div>{defaultText}</div>
      </Check>
    )

    const { container } = render(() => (
      <PermixProvider permix={permix}>
        <TestComponent />
      </PermixProvider>
    ))

    expect(container.innerHTML).not.toContain(defaultText)
    expect(container.innerHTML).toContain(otherwiseText)

    permix.setup({
      post: {
        create: false,
      },
    })

    await waitFor(() => {
      expect(container.innerHTML).toContain(defaultText)
      expect(container.innerHTML).not.toContain(otherwiseText)
    })
  })

  it('should validate ts props', () => {
    const permix = createPermix<{
      post: ['create']
    }>()

    permix.setup({
      post: {
        create: true,
      },
    })

    const { Check } = createComponents(permix)

    const TestEntityComponent = () => (
      // @ts-expect-error path does not exist
      <Check path="not-exist">
        <div>Entity prop</div>
      </Check>
    )

    const TestActionComponent = () => (
      // @ts-expect-error path does not exist
      <Check path="post.not-exist">
        <div>Action prop</div>
      </Check>
    )

    expect(() =>
      render(() => (
        <PermixProvider permix={permix}>
          <TestEntityComponent />
        </PermixProvider>
      ))
    ).toThrow(PermixRuleNotDefinedError)

    expect(() =>
      render(() => (
        <PermixProvider permix={permix}>
          <TestActionComponent />
        </PermixProvider>
      ))
    ).toThrow(PermixRuleNotDefinedError)
  })

  it('should not re-hydrate when a signal read by a setup hook changes', () => {
    const permix = createPermix<{
      post: [{ name: 'edit'; type: { id: string } }]
    }>()
    const [user, setUser] = createSignal('a')
    permix.hook('setup', () => {
      user()
    })

    render(() => (
      <PermixProvider permix={permix}>
        <PermixHydrate state={{ post: { edit: false } }}>
          <span />
        </PermixHydrate>
      </PermixProvider>
    ))
    permix.setup({ post: { edit: (post) => post?.id === '1' } })
    setUser('b')

    expect(permix.check('post.edit', { id: '1' })).toBe(true)
  })

  it('types data from the action at the path', () => {
    type Definition = ValidateDefinition<{
      post: [
        'read',
        { name: 'edit'; type: { authorId: string } },
        { name: 'delete'; type: { authorId: string }; required: true },
      ]
    }>
    const { Check } = createComponents<Definition>()

    // Type-only: never rendered.
    function TypeOnly() {
      return (
        <>
          <Check path="post.read">-</Check>
          {/* @ts-expect-error no `type`: `data` is not allowed */}
          <Check path="post.read" data={{ authorId: '1' }}>
            -
          </Check>
          <Check path="post.edit">-</Check>
          <Check path="post.edit" data={{ authorId: '1' }}>
            -
          </Check>
          {/* @ts-expect-error wrong `data` type */}
          <Check path="post.edit" data={{ id: 1 }}>
            -
          </Check>
          <Check path="post.delete" data={{ authorId: '1' }}>
            -
          </Check>
          {/* @ts-expect-error `required: true`: `data` is required */}
          <Check path="post.delete">-</Check>
          <PermixHydrate<Definition>
            // @ts-expect-error `create` is not an action of the definition
            state={{ post: { create: true } }}
          >
            -
          </PermixHydrate>
        </>
      )
    }
    expectTypeOf(TypeOnly).toBeFunction()
  })
})
