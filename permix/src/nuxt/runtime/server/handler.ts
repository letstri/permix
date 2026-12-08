import { defineEventHandler, setResponseHeader } from '#imports'

import { getPermixContext } from './utils'

// Context for pages whose HTML is shared between users. Never cache it.
export default defineEventHandler(async (event: any) => {
  setResponseHeader(event, 'cache-control', 'private, no-store')
  return { context: await getPermixContext(event) }
})
