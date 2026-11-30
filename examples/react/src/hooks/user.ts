import { useEffect, useState } from 'react'

export interface User {
  id: string
  name: string
}

export function useUser() {
  const [user, setUser] = useState<User | null>(null)

  useEffect(() => {
    // Simulate a network request
    const timeout = setTimeout(() => {
      setUser({
        id: Math.random() < 0.5 ? '1' : '2',
        name: 'John Doe',
      })
    }, 1000)

    return () => {
      clearTimeout(timeout)
    }
  }, [])

  return user
}
