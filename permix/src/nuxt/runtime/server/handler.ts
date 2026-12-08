import { defineHandler, setHeader } from './h3'
import { getPermixContext } from './utils'

// Context for pages whose HTML is shared between users. Never cache it: the
// module also adds `cache: false` / `isr: false` route rules for this route.
export default defineHandler(async (event: any) => {
  setHeader(event, 'cache-control', 'private, no-store')
  return { context: await getPermixContext(event) }
})
