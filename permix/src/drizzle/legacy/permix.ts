import type { Table } from 'drizzle-orm'
import { Table as DrizzleTable, is } from 'drizzle-orm'

import type { Permix as PermixCore } from '../../core'
import { createPermix as createPermixCore } from '../../core'
import { PermixInvalidActionsError } from '../errors'

/** Default actions when `actions` is omitted. */
export const DEFAULT_DRIZZLE_ACTIONS = [
  'create',
  'read',
  'update',
  'delete',
] as const

export type DefaultDrizzleAction = (typeof DEFAULT_DRIZZLE_ACTIONS)[number]

/** Keys of `S` whose values are Drizzle `Table`s; other exports are dropped. */
export type DrizzleTableKeys<S> = {
  [K in keyof S]: S[K] extends Table<any> ? K & string : never
}[keyof S]

/** {@link Definition} from a Drizzle schema: same `actions` for every table. */
export type DrizzleDefinition<
  S,
  Actions extends readonly string[] = readonly DefaultDrizzleAction[],
> = {
  [K in DrizzleTableKeys<S>]: [...Actions]
}

export interface CreateDrizzlePermixOptions<Actions extends readonly string[]> {
  /**
   * Actions for every table; pass `as const` to keep literal types.
   * @default ['create', 'read', 'update', 'delete']
   */
  actions?: Actions
}

/** Core Permix plus Drizzle metadata. */
export interface DrizzlePermix<
  S,
  Actions extends readonly string[],
> extends PermixCore<DrizzleDefinition<S, Actions>> {
  /** Actions generated for every table. */
  readonly actions: Actions

  /** Table names found in the schema. */
  readonly tables: DrizzleTableKeys<S>[]
}

/**
 * Permix instance mirroring a Drizzle v0 schema: each table is an entity with
 * the same actions (CRUD by default). Non-table exports (`relations`, enums,
 * …) are skipped in types and at runtime; pass `import * as schema` as-is.
 */
export function createPermix<
  S extends Record<string, unknown>,
  const Actions extends readonly string[] = readonly DefaultDrizzleAction[],
>(
  schema: S,
  options: CreateDrizzlePermixOptions<Actions> = {}
): DrizzlePermix<S, Actions> {
  const actions = (options.actions ??
    DEFAULT_DRIZZLE_ACTIONS) as unknown as Actions

  if (!Array.isArray(actions) || actions.length === 0) {
    throw new PermixInvalidActionsError()
  }

  const tables = Object.entries(schema)
    .filter(([, value]) => is(value as object, DrizzleTable))
    .map(([key]) => key) as DrizzleTableKeys<S>[]

  type D = DrizzleDefinition<S, Actions>

  const permix = createPermixCore<D>()

  return Object.assign(permix, { actions, tables })
}

/** {@link createPermix} return type. */
export type DrizzlePermixInstance<
  S extends Record<string, unknown>,
  Actions extends readonly string[] = readonly DefaultDrizzleAction[],
> = ReturnType<typeof createPermix<S, Actions>>
