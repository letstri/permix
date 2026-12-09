import { createMiddleware, createStart } from '@tanstack/react-start'

import { getSessionFromRequest } from '@/lib/auth'
import { permix, rulesFor } from '@/lib/permix'

// `.server()` lives in app code so TanStack Start strips the callback and its server-only
// imports (`@/lib/auth`) from the client bundle; hiding it in the library would leak them.
const permixMiddleware = createMiddleware().server(
  permix.createSetupHandler(async ({ request }) =>
    rulesFor(getSessionFromRequest(request))
  )
)

export const startInstance = createStart(() => ({
  requestMiddleware: [permixMiddleware],
}))
