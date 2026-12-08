export default defineEventHandler(async (event) => {
  const flags = await getPermix(event, 'flags')
  return { beta: flags.check('beta.enabled') }
})
