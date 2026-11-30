import { createSignal, onCleanup, onMount } from 'solid-js'

export interface User {
  id: string
  name: string
}

export function useUser() {
  const [user, setUser] = createSignal<User | null>(null)

  onMount(() => {
    // Simulate a network request
    const timeout = setTimeout(() => {
      setUser({
        id: Math.random() < 0.5 ? '1' : '2',
        name: 'John Doe',
      })
    }, 1000)

    onCleanup(() => {
      clearTimeout(timeout)
    })
  })

  return user
}
