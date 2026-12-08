import { definePermix } from 'permix/nuxt/define'

export default definePermix<
  { beta: ['enabled'] },
  { role: 'admin' | 'user' | 'guest' }
>(({ role }) => ({
  beta: { enabled: role === 'admin' },
}))
