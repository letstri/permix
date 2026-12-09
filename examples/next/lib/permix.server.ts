import { createPermix } from 'permix/next'

import { getSession } from '@/lib/auth'
import type { PermissionsDefinition } from '@/lib/permix'
import { rulesFor } from '@/lib/permix'

// Resolves rules once per request on first use (layout, page or route handler),
// so render order doesn't matter. Methods are async.
export const permix = createPermix<PermissionsDefinition>(async () =>
  rulesFor(await getSession())
)
