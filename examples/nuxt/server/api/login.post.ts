export default defineEventHandler(async (event) => {
  const { user } = await readBody<{ user: string | null }>(event)
  if (user) {
    setCookie(event, 'user', user, { path: '/' })
  } else {
    deleteCookie(event, 'user', { path: '/' })
  }
  return { ok: true }
})
