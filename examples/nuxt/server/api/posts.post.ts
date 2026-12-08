export default defineEventHandler(async (event) => {
  await requirePermission(event, 'post.create')
  return { ok: true }
})
