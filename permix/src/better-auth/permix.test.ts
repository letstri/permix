import { createAccessControl } from 'better-auth/plugins/access'
import {
  defaultAc as adminDefaultAc,
  defaultRoles as adminDefaultRoles,
} from 'better-auth/plugins/admin/access'
import {
  defaultAc as orgDefaultAc,
  defaultRoles as orgDefaultRoles,
} from 'better-auth/plugins/organization/access'
import { describe, expect, expectTypeOf, it } from 'vitest'

import type { MergePermix, Rules } from '../core'
import { createPermix } from '../core'
import type { AccessControlDefinition, RoleRules } from './permix'
import { createRoleRules } from './permix'

const statement = {
  project: ['create', 'share', 'update', 'delete'],
  organization: ['update', 'delete'],
} as const

const ac = createAccessControl(statement)

const member = ac.newRole({ project: ['create'] })
const admin = ac.newRole({
  project: ['create', 'update'],
  organization: ['update'],
})
const owner = ac.newRole({
  project: ['create', 'share', 'update', 'delete'],
  organization: ['update', 'delete'],
})

const roleRules = createRoleRules(ac, { owner, admin, member })

const none = {
  project: { create: false, share: false, update: false, delete: false },
  organization: { update: false, delete: false },
}

describe('better-auth createRoleRules', () => {
  it('maps a single role to booleans for every statement action', () => {
    expect(roleRules('member')).toStrictEqual({
      project: { create: true, share: false, update: false, delete: false },
      organization: { update: false, delete: false },
    })
  })

  it('grants an action when any role grants it', () => {
    expect(roleRules(['member', 'admin'])).toStrictEqual({
      project: { create: true, share: false, update: true, delete: false },
      organization: { update: true, delete: false },
    })
  })

  it('splits comma-separated role values like Better Auth stores them', () => {
    expect(roleRules('member, admin')).toStrictEqual(
      roleRules(['member', 'admin'])
    )
    expect(roleRules('owner,')).toStrictEqual(roleRules('owner'))
  })

  it('denies everything for null, undefined, empty and unknown roles', () => {
    expect(roleRules(null)).toStrictEqual(none)
    expect(roleRules(undefined)).toStrictEqual(none)
    expect(roleRules('')).toStrictEqual(none)
    expect(roleRules([])).toStrictEqual(none)
    expect(roleRules('superuser')).toStrictEqual(none)
  })

  it('splits comma-separated array items, like parseRoleList', () => {
    expect(roleRules(['owner,member'])).toStrictEqual(roleRules('owner,member'))
  })

  it('uses defaultRole for empty role values, like the admin plugin', () => {
    const rules = createRoleRules(
      ac,
      { owner, admin, member },
      {
        defaultRole: 'member',
      }
    )

    expect(rules(null)).toStrictEqual(roleRules('member'))
    expect(rules(undefined)).toStrictEqual(roleRules('member'))
    expect(rules('')).toStrictEqual(roleRules('member'))
    expect(rules('admin')).toStrictEqual(roleRules('admin'))
    // A non-empty unknown role is not replaced by the default.
    expect(rules('superuser')).toStrictEqual(none)
    expect(rules([])).toStrictEqual(roleRules('member'))
    // Separator-only values are not empty for Better Auth either.
    expect(rules(',')).toStrictEqual(none)
    expect(rules(' ')).toStrictEqual(none)
  })

  it('denies roles without usable statements instead of throwing', () => {
    const rules = createRoleRules(ac, {
      member,
      broken: { statements: null },
      missing: {},
      nested: { statements: { project: null } },
    } as unknown as Record<string, typeof member>)

    expect(rules('broken')).toStrictEqual(none)
    expect(rules('missing')).toStrictEqual(none)
    expect(rules('nested')).toStrictEqual(none)
    expect(rules('broken,member')).toStrictEqual(roleRules('member'))
  })

  it('ignores inherited object keys used as role names', () => {
    expect(roleRules('toString')).toStrictEqual(none)
    expect(roleRules('__proto__')).toStrictEqual(none)
  })

  it('keeps prototype-like resource names as own resources', () => {
    const rules = createRoleRules(
      {
        statements: {
          ['__proto__']: ['read'],
          constructor: ['read'],
        } as const,
      },
      // Roles without these resources: `grants.constructor` is inherited.
      {
        reader: { statements: { ['__proto__']: ['read'] } },
        empty: { statements: {} },
      }
    )

    const denied = rules('empty')
    expect(Object.getPrototypeOf(denied)).toBe(Object.prototype)
    expect(Object.keys(denied)).toStrictEqual(['__proto__', 'constructor'])
    expect(
      Object.getOwnPropertyDescriptor(denied, '__proto__')?.value
    ).toStrictEqual({ read: false })
    expect(denied.constructor).toStrictEqual({ read: false })

    expect(rules('reader').constructor).toStrictEqual({ read: false })
  })

  it('ignores grants outside the access control statement', () => {
    const rules = createRoleRules(
      { statements: { post: ['read'] } as const },
      { reader: { statements: { post: ['read', 'write'], user: ['ban'] } } }
    )

    expect(rules('reader')).toStrictEqual({ post: { read: true } })
  })

  it('returns a fresh object on every call', () => {
    const first = roleRules('member')
    first.project.create = false

    expect(roleRules('member').project.create).toBe(true)
  })

  it('drives a Permix instance built from the statement', () => {
    const permix = createPermix<AccessControlDefinition<typeof statement>>()

    permix.setup(roleRules('admin'))

    expect(permix.check('project.update')).toBe(true)
    expect(permix.check('project.delete')).toBe(false)
    expect(permix.check('organization.update')).toBe(true)
    expect(permix.check('organization.~all')).toBe(false)
  })

  it('works with the default organization plugin roles', () => {
    const rules = createRoleRules(orgDefaultAc, orgDefaultRoles)

    expect(rules('member').member).toStrictEqual({
      create: false,
      update: false,
      delete: false,
    })
    expect(rules('admin').organization).toStrictEqual({
      update: true,
      delete: false,
    })
    expect(rules('owner').organization).toStrictEqual({
      update: true,
      delete: true,
    })
  })

  it('works with the default admin plugin roles', () => {
    const rules = createRoleRules(adminDefaultAc, adminDefaultRoles)

    expect(rules('user').user.ban).toBe(false)
    expect(rules('admin').user.ban).toBe(true)
    // Not granted to the default admin role.
    expect(rules('admin').user['impersonate-admins']).toBe(false)
  })

  it('matches the admin plugin default role for users without a role', () => {
    const rules = createRoleRules(adminDefaultAc, adminDefaultRoles, {
      defaultRole: 'user',
    })

    expect(rules(null)).toStrictEqual(rules('user'))
  })

  describe('types', () => {
    it('derives the definition from the statement', () => {
      expectTypeOf<AccessControlDefinition<typeof statement>>().toEqualTypeOf<{
        project: ['create', 'share', 'update', 'delete']
        organization: ['update', 'delete']
      }>()
    })

    it('returns booleans for every statement action', () => {
      expectTypeOf(roleRules('member')).toEqualTypeOf<
        RoleRules<typeof statement>
      >()
      expectTypeOf(roleRules('member').project).toEqualTypeOf<{
        create: boolean
        share: boolean
        update: boolean
        delete: boolean
      }>()
    })

    it('accepts role names, any string, arrays and nullish values', () => {
      roleRules('owner')
      roleRules('owner,admin')
      roleRules(['owner', 'custom'])
      roleRules(null)
      roleRules(undefined)

      // @ts-expect-error numbers are not role values
      expect(roleRules(1)).toStrictEqual(none)
    })

    it('spreads into rules of a wider definition with data-aware actions', () => {
      interface Project {
        id: string
        ownerId: string
      }

      type Definition = MergePermix<
        AccessControlDefinition<typeof statement>,
        {
          project: [{ name: 'archive'; type: Project }]
          comment: ['create']
        }
      >

      const base = roleRules('member')
      const rules: Rules<Definition> = {
        ...base,
        project: {
          ...base.project,
          archive: (project) => project?.ownerId === 'user-1',
        },
        comment: { create: true },
      }

      const permix = createPermix<Definition>()
      permix.setup(rules)

      expect(permix.check('project.create')).toBe(true)
      expect(
        permix.check('project.archive', { id: 'p', ownerId: 'user-1' })
      ).toBe(true)
      expect(permix.check('comment.create')).toBe(true)
    })

    it('only accepts a configured role name as defaultRole', () => {
      createRoleRules(ac, { owner, member }, { defaultRole: 'member' })
      // @ts-expect-error not one of the roles
      createRoleRules(ac, { owner, member }, { defaultRole: 'admin' })
    })

    it('rejects an access control without statements', () => {
      // @ts-expect-error `statements` is required
      createRoleRules({}, { member })
    })
  })
})
