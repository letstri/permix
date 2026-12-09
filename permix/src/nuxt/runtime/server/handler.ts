import { defineHandler, setHeader } from './h3'
import type { PermixRequestState } from './utils'
import { createPermixRequestState } from './utils'

// Context for shared-HTML pages. Never cached (module also sets
// `cache: false`/`isr: false` route rules). If `server/permix.ts` throws:
// logs and returns `{ denied: true }`, not 500; browser denies all checks and
// exposes `usePermix().error`.
export default defineHandler(async (event: any) => {
  setHeader(event, 'cache-control', 'private, no-store')
  event.context.$permix ??= createPermixRequestState(event)
  const state = event.context.$permix as PermixRequestState
  return (await state.tryContext()) ?? { denied: true as const }
})
