import { onMount } from 'svelte'

export interface User {
  id: string
  name: string
}

let user = $state<User | null>(null)

export function useUser() {
  onMount(() => {
    const timeout = setTimeout(() => {
      user = {
        id: Math.random() < 0.5 ? '1' : '2',
        name: 'John Doe',
      }
    }, 1000)

    return () => {
      clearTimeout(timeout)
    }
  })

  return {
    get current() {
      return user
    },
  }
}
