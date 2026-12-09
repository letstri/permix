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
 * Options for {@link createRoleRules}.
 */
export interface RoleRulesOptions<Name extends string> {
  /**
   * The role to use when the role value is empty (`null`, `undefined`, `''`).
   *
   * Better Auth's admin plugin treats a user without a role as
   * `options.defaultRole`, or `'user'` when that isn't set. Pass the same value
   * here so Permix grants what Better Auth grants. Leave it unset for the
   * organization plugin, where every member has a role.
   */
  readonly defaultRole?: Name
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

/**
 * Split role values the way Better Auth's `parseRoleList` does: strings and
 * array items alike are split on commas, then trimmed.
 */
function parseRoles(value: unknown): string[] {
  const list: unknown[] = Array.isArray(value) ? value : [value]

  return list
    .filter((role): role is string => typeof role === 'string')
    .flatMap((role) => role.split(','))
    .map((role) => role.trim())
    .filter(Boolean)
}

/** Values for which Better Auth's admin plugin falls back to `defaultRole`. */
function isEmptyRole(value: unknown): boolean {
  return (
    value === null ||
    value === undefined ||
    value === '' ||
    (Array.isArray(value) && value.length === 0)
  )
}

/**
 * Turn Better Auth access control roles into Permix rules.
 *
 * Pass the same `ac` and `roles` you give Better Auth's `organization()` or
 * `admin()` plugin. The returned function takes the session's role value and
 * returns a rules object where an action is `true` when **any** of the roles
 * grants it.
 *
 * Role values are split on commas and trimmed (`'admin, member'`), the way the
 * organization plugin parses them, so `member.role` and `user.role` can be
 * passed as is. An empty value uses `options.defaultRole` when set. Unknown role
 * names, `null`, `undefined`, any other non-string value and roles without
 * usable `statements` grant nothing; they never throw, so a stale or malformed
 * role denies instead of crashing a request.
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
 *
 * // Admin plugin: users without a role get the default role
 * const userRules = createRoleRules(ac, { owner, member }, { defaultRole: 'member' })
 * userRules(null) // { project: { create: true, delete: false } }
 * ```
 */
export function createRoleRules<
  const S extends AccessControlStatements,
  const R extends Record<string, AccessControlRole>,
>(
  ac: AccessControlLike<S>,
  roles: R,
  options: RoleRulesOptions<keyof R & string> = {}
): (role: RoleValue<keyof R & string>) => RoleRules<S> {
  const { statements } = ac

  return (value) => {
    const names = parseRoles(value)

    // Only a missing role gets the default: a malformed one such as `','`
    // matches no role, as in Better Auth.
    if (isEmptyRole(value) && options.defaultRole !== undefined) {
      names.push(options.defaultRole)
    }

    // Skip roles whose `statements` isn't an object, e.g. a dynamic role
    // mapped from a missing `permission` column, so they deny instead of
    // throwing.
    const granted = names
      .filter((name) => Object.hasOwn(roles, name))
      .map((name): unknown => roles[name]?.statements)
      .filter(
        (grants): grants is AccessControlRole['statements'] =>
          typeof grants === 'object' && grants !== null
      )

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
