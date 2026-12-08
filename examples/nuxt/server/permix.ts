import { users } from '#shared/users'

const guest = { userId: null, role: 'guest' } as const

// Runs once per request. Return JSON-serializable data: pages with shared HTML
// fetch it from `/_permix` and re-run the rules in the browser.
export default definePermixContext((event) => {
  const name = getCookie(event, 'user')
  return name && Object.hasOwn(users, name)
    ? users[name as keyof typeof users]
    : guest
})
