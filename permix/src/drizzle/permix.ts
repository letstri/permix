import type { ExtractTablesFromSchema } from 'drizzle-orm'
import { extractTablesFromSchema } from 'drizzle-orm'

import type { Permix as PermixCore } from '../core'
import { createPermix as createPermixCore } from '../core'
import { PermixInvalidActionsError } from './errors'

/** Default actions when `actions` is omitted. */
export const DEFAULT_DRIZZLE_ACTIONS = [
  'create',
  'read',
  'update',
  'delete',
] as const

export type DefaultDrizzleAction = (typeof DEFAULT_DRIZZLE_ACTIONS)[number]

/** Keys of `S` Drizzle v1 treats as tables/views; other exports are dropped. */
export type DrizzleTableKeys<S extends Record<string, unknown>> =
  keyof ExtractTablesFromSchema<S> & string

/**
 * {@link import('../core/definitions').Definition} from a Drizzle schema: same
 * `actions` for every table/view.
 */
export type DrizzleDefinition<
  S extends Record<string, unknown>,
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
  S extends Record<string, unknown>,
  Actions extends readonly string[],
> extends PermixCore<DrizzleDefinition<S, Actions>> {
  /** Actions generated for every table. */
  readonly actions: Actions

  /** Table and view names found in the schema. */
  readonly tables: DrizzleTableKeys<S>[]
}

/**
 * Permix instance mirroring a Drizzle **v1** schema: each table/view is an
 * entity with the same actions (CRUD by default). Uses
 * `extractTablesFromSchema`, so `defineRelations(...)` and other non-entity
 * exports are skipped; pass `import * as schema` as-is. Drizzle v0
 * (`drizzle-orm@<1`): use `permix/drizzle/legacy`.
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

  const tables = Object.keys(
    extractTablesFromSchema(schema)
  ) as DrizzleTableKeys<S>[]

  type D = DrizzleDefinition<S, Actions>

  const permix = createPermixCore<D>()

  return Object.assign(permix, { actions, tables })
}

/** {@link createPermix} return type. */
export type DrizzlePermixInstance<
  S extends Record<string, unknown>,
  Actions extends readonly string[] = readonly DefaultDrizzleAction[],
> = ReturnType<typeof createPermix<S, Actions>>
