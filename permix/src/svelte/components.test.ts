import { fireEvent, render, waitFor } from '@testing-library/svelte'
import type { Snippet } from 'svelte'
import { tick } from 'svelte'
import { describe, expect, expectTypeOf, it } from 'vitest'

import { createPermix } from '../core'
import CreateApp from './__fixtures__/CreateApp.svelte'
import EditApp from './__fixtures__/EditApp.svelte'
import HydrateApp from './__fixtures__/HydrateApp.svelte'
import HydrateEditApp from './__fixtures__/HydrateEditApp.svelte'
import HydrateLogApp from './__fixtures__/HydrateLogApp.svelte'
import HydrateSwapApp from './__fixtures__/HydrateSwapApp.svelte'
import ReadApp from './__fixtures__/ReadApp.svelte'
import ReverseApp from './__fixtures__/ReverseApp.svelte'
import { createComponents } from './components'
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

    const { getByTestId } = render(HydrateApp, {
      props: { permix: permixClient, state: dehydrated },
    })

    expect(getByTestId('create')).toHaveTextContent('true')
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

    const { getByTestId } = render(HydrateApp, {
      props: { permix: permixClient, state: dehydrated },
    })

    expect(getByTestId('create')).toHaveTextContent('true')
    expect(getByTestId('ready')).toHaveTextContent('false')
  })

  it('should rehydrate when state changes', async () => {
    const permix = createPermix<{
      post: ['create', 'read']
    }>()

    const { getByTestId, rerender } = render(HydrateApp, {
      props: { permix, state: { post: { create: true, read: false } } },
    })

    expect(getByTestId('create')).toHaveTextContent('true')

    await rerender({ permix, state: { post: { create: false, read: false } } })

    expect(getByTestId('create')).toHaveTextContent('false')
  })

  it('renders `state` first like the server, then the rules from setup()', async () => {
    const permix = createPermix<{ post: ['create', 'read'] }>()
    permix.setup({ post: { create: false, read: false } })

    const rendered: string[] = []
    const log = (create: string) => {
      rendered.push(create)
    }

    const { getByTestId, rerender } = render(HydrateLogApp, {
      props: { permix, state: { post: { create: true, read: false } }, log },
    })
    await tick()

    // The first render uses `state`, like the server (see
    // hydrate.ssr.test.ts), so hydration matches its markup.
    expect(rendered[0]).toBe('true')
    expect(getByTestId('create')).toHaveTextContent('false')

    // Later `state` updates don't override `setup()` either.
    await rerender({
      permix,
      state: { post: { create: true, read: true } },
      log,
    })
    expect(getByTestId('create')).toHaveTextContent('false')
    expect(permix.getRules()).toStrictEqual({
      post: { create: false, read: false },
    })
  })

  it('hydrates a swapped provider instance when `state` is unchanged', async () => {
    const first = createPermix<{ post: ['create', 'read'] }>()
    const second = createPermix<{ post: ['create', 'read'] }>()

    const { getByTestId } = render(HydrateSwapApp, {
      props: {
        first,
        second,
        dehydrated: { post: { create: true, read: false } },
      },
    })

    expect(getByTestId('create')).toHaveTextContent('true')

    await fireEvent.click(getByTestId('swap'))

    expect(second.getRules()).toStrictEqual({
      post: { create: true, read: false },
    })
    expect(getByTestId('create')).toHaveTextContent('true')
  })

  it('ignores a new state once setup() has run', async () => {
    const permix = createPermix<{
      post: [{ name: 'edit'; type: { authorId: string }; required: true }]
    }>()

    const { getByTestId, rerender } = render(HydrateEditApp, {
      props: { permix, state: { post: { edit: true } } },
    })

    expect(getByTestId('own')).toHaveTextContent('true')
    expect(getByTestId('other')).toHaveTextContent('true')

    permix.setup({ post: { edit: (post) => post.authorId === '1' } })

    await waitFor(() => {
      expect(getByTestId('other')).toHaveTextContent('false')
    })

    await rerender({ permix, state: { post: { edit: true } } })

    expect(getByTestId('own')).toHaveTextContent('true')
    expect(getByTestId('other')).toHaveTextContent('false')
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

    const { getByText } = render(CreateApp, { props: { permix } })

    expect(getByText('Post can be created')).toBeInTheDocument()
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

    const { container: container1 } = render(EditApp, {
      props: { permix, authorId: '1' },
    })

    expect(container1.innerHTML).toContain('Post can be created')

    const { container: container2 } = render(EditApp, {
      props: { permix, authorId: '2' },
    })

    expect(container2.innerHTML).not.toContain('Post can be created')
    expect(container2.innerHTML).toContain('Post cannot be created')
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

    const { container } = render(ReadApp, { props: { permix } })

    expect(container.innerHTML).not.toContain('Post can be read')

    permix.setup({
      post: {
        read: true,
      },
    })

    await waitFor(() => {
      expect(container.innerHTML).toContain('Post can be read')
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

    const { container } = render(ReverseApp, { props: { permix } })

    expect(container.innerHTML).not.toContain('Default slot')
    expect(container.innerHTML).toContain('Otherwise slot')

    permix.setup({
      post: {
        create: false,
      },
    })

    await waitFor(() => {
      expect(container.innerHTML).toContain('Default slot')
      expect(container.innerHTML).not.toContain('Otherwise slot')
    })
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

    // Type-only: never called. svelte-check types `<Check>` in markup through
    // the construct signature, so these mirror markup usage.
    function TypeOnly(target: Element, children: Snippet) {
      return [
        new Check({ target, props: { path: 'post.read', children } }),
        new Check({
          target,
          // @ts-expect-error no `type`: `data` is not allowed
          props: { path: 'post.read', data: { authorId: '1' }, children },
        }),
        new Check({ target, props: { path: 'post.edit', children } }),
        new Check({
          target,
          props: { path: 'post.edit', data: { authorId: '1' }, children },
        }),
        new Check({
          target,
          // @ts-expect-error wrong `data` type
          props: { path: 'post.edit', data: { id: 1 }, children },
        }),
        new Check({
          target,
          props: { path: 'post.delete', data: { authorId: '1' }, children },
        }),
        new Check({
          target,
          // @ts-expect-error `required: true`: `data` is required
          props: { path: 'post.delete', children },
        }),
        // @ts-expect-error not a path
        new Check({ target, props: { path: 'post.nope', children } }),
      ]
    }
    expectTypeOf(TypeOnly).toBeFunction()
  })
})
