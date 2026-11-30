import { onMounted, onUnmounted, ref } from 'vue'

export interface User {
  id: string
  name: string
}

export function useUser() {
  const user = ref<User | null>(null)

  let timeout: ReturnType<typeof setTimeout> | undefined

  onMounted(() => {
    // Simulate a network request
    timeout = setTimeout(() => {
      user.value = {
        id: Math.random() < 0.5 ? '1' : '2',
        name: 'John Doe',
      }
    }, 1000)
  })

  onUnmounted(() => {
    clearTimeout(timeout)
  })

  return user
}
