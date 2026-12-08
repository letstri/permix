/**
 * Structural mirror of Better Auth's `Statements`: resources mapped to the
 * actions they allow, as passed to `createAccessControl(statement)`.
 *
 * Typed structurally so `permix/better-auth` has no runtime or type
 * dependency on `better-auth`.
 */
export interface AccessControlStatements {
  readonly [resource: string]: readonly string[]
}

/**
 * The part of a Better Auth `AccessControl` (`createAccessControl(...)`) that
 * Permix reads.
 */
export interface AccessControlLike<S extends AccessControlStatements> {
  readonly statements: S
}

/**
 * The part of a Better Auth `Role` (`ac.newRole(...)`) that Permix reads.
 */
export interface AccessControlRole {
  readonly statements: {
    readonly [resource: string]: readonly string[] | undefined
  }
}

/**
 * A Permix definition mirroring a Better Auth access control statement: every
 * resource becomes an entity with the statement's actions.
 *
 * @example
 * ```ts
 * const statement = { project: ['create', 'delete'] } as const
 *
 * type D = AccessControlDefinition<typeof statement>
 * // { project: ['create', 'delete'] }
 * ```
 */
export type AccessControlDefinition<S extends AccessControlStatements> = {
  -readonly [K in keyof S & string]: [...S[K]]
}

/**
 * The rules {@link createRoleRules} produces: a `boolean` for every action of
 * every resource in the statement.
 *
 * Plain booleans fit any definition that declares the same paths without
 * `required: true`, so you can spread them into a wider rules object.
 */
export type RoleRules<S extends AccessControlStatements> = {
  -readonly [K in keyof S & string]: { [A in S[K][number]]: boolean }
}

/**
 * The role value Better Auth stores: `member.role` (organization plugin) or
 * `user.role` (admin plugin). Both may hold several comma-separated roles.
 */
export type RoleValue<Name extends string = string> =
  | Name
  | (string & {})
  | readonly (Name | (string & {}))[]
  | null
  | undefined

function parseRoles(value: unknown): string[] {
  const list: unknown[] =
    typeof value === 'string'
      ? value.split(',')
      : Array.isArray(value)
        ? value
        : []

  return list
    .filter((role): role is string => typeof role === 'string')
    .map((role) => role.trim())
    .filter(Boolean)
}

/**
 * Turn Better Auth access control roles into Permix rules.
 *
 * Pass the same `ac` and `roles` you give Better Auth's `organization()` or
 * `admin()` plugin. The returned function takes the session's role value and
 * returns a rules object where an action is `true` when **any** of the roles
 * grants it.
 *
 * Role values are split on commas (`'admin,member'`), so `member.role` and
 * `user.role` can be passed as is. Unknown role names, `null`, `undefined` and
 * any other non-string value grant nothing; they never throw, so a stale or
 * malformed role denies instead of crashing a request.
 *
 * @example
 * ```ts
 * import { createAccessControl } from 'better-auth/plugins/access'
 * import { createRoleRules } from 'permix/better-auth'
 *
 * const ac = createAccessControl({ project: ['create', 'delete'] } as const)
 * const owner = ac.newRole({ project: ['create', 'delete'] })
 * const member = ac.newRole({ project: ['create'] })
 *
 * const roleRules = createRoleRules(ac, { owner, member })
 *
 * roleRules('member') // { project: { create: true, delete: false } }
 * roleRules('owner,member') // { project: { create: true, delete: true } }
 * roleRules(null) // { project: { create: false, delete: false } }
 * ```
 */
export function createRoleRules<
  const S extends AccessControlStatements,
  const R extends Record<string, AccessControlRole>,
>(
  ac: AccessControlLike<S>,
  roles: R
): (role: RoleValue<keyof R & string>) => RoleRules<S> {
  const { statements } = ac

  return (value) => {
    const granted = parseRoles(value)
      .filter((name) => Object.hasOwn(roles, name))
      .map((name) => roles[name].statements)

    // `Object.fromEntries` and `Object.hasOwn` keep keys like `__proto__` or
    // `constructor` from touching prototypes.
    return Object.fromEntries(
      Object.entries(statements).map(([resource, actions]) => [
        resource,
        Object.fromEntries(
          actions.map((action) => [
            action,
            granted.some((grants) => {
              const allowed = Object.hasOwn(grants, resource)
                ? grants[resource]
                : undefined

              return Array.isArray(allowed) && allowed.includes(action)
            }),
          ])
        ),
      ])
    ) as RoleRules<S>
  }
}
