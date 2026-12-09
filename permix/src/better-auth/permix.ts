/**
 * Structural mirror of Better Auth's `Statements` (resource → actions, as given
 * to `createAccessControl`), so there is no dependency on `better-auth`.
 */
export interface AccessControlStatements {
  readonly [resource: string]: readonly string[]
}

/** Part of a Better Auth `AccessControl` Permix reads. */
export interface AccessControlLike<S extends AccessControlStatements> {
  readonly statements: S
}

/** Part of a Better Auth `Role` (`ac.newRole()`) Permix reads. */
export interface AccessControlRole {
  readonly statements: {
    readonly [resource: string]: readonly string[] | undefined
  }
}

export interface RoleRulesOptions<Name extends string> {
  /**
   * Role for an empty value (`null`, `undefined`, `''`, `[]`). Match the admin plugin's
   * `defaultRole` (its default: `'user'`); leave unset for the organization plugin.
   */
  readonly defaultRole?: Name
}

/** Permix definition from a Better Auth statement: each resource becomes an entity. */
export type AccessControlDefinition<S extends AccessControlStatements> = {
  -readonly [K in keyof S & string]: [...S[K]]
}

/**
 * {@link createRoleRules} output: a `boolean` per action. Spreadable into wider
 * rules whose same paths lack `required: true`.
 */
export type RoleRules<S extends AccessControlStatements> = {
  -readonly [K in keyof S & string]: { [A in S[K][number]]: boolean }
}

/** `member.role` (organization) or `user.role` (admin); may be comma-separated. */
export type RoleValue<Name extends string = string> =
  | Name
  | (string & {})
  | readonly (Name | (string & {}))[]
  | null
  | undefined

/** Like Better Auth's `parseRoleList`: split strings and array items on commas, trim. */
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
 * Better Auth roles → Permix rules. Pass the `ac` and `roles` given to
 * `organization()`/`admin()`; the result maps a role value to rules where an
 * action is `true` if **any** role grants it. Values are comma-split and
 * trimmed; empty uses `defaultRole`. Unknown, non-string or malformed roles
 * grant nothing and never throw.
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

    // Only a missing role gets the default; malformed (`','`) matches none, as in Better Auth.
    if (isEmptyRole(value) && options.defaultRole !== undefined) {
      names.push(options.defaultRole)
    }

    // Non-object `statements` (e.g. dynamic role with missing `permission`) deny, not throw.
    const granted = names
      .filter((name) => Object.hasOwn(roles, name))
      .map((name): unknown => roles[name]?.statements)
      .filter(
        (grants): grants is AccessControlRole['statements'] =>
          typeof grants === 'object' && grants !== null
      )

    // `fromEntries`/`hasOwn` keep `__proto__`/`constructor` keys off prototypes.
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
