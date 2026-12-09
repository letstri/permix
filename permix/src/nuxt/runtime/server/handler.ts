import { defineHandler, setHeader } from './h3'
import type { PermixRequestState } from './utils'
import { createPermixRequestState } from './utils'

// Context for pages whose HTML is shared between users. Never cache it: the
// module also adds `cache: false` / `isr: false` route rules for this route.
//
// When `server/permix.ts` throws, answers `{ denied: true }` instead of a 500
// (the error is logged here): the browser then denies every check and exposes
// the failure through `usePermix().error`.
export default defineHandler(async (event: any) => {
  setHeader(event, 'cache-control', 'private, no-store')
  event.context.$permix ??= createPermixRequestState(event)
  const state = event.context.$permix as PermixRequestState
  return (await state.tryContext()) ?? { denied: true as const }
})
