import { Cause, Context, Effect, Exit } from 'effect'
import { describe, expect, expectTypeOf, it } from 'vitest'

import type { ValidateDefinition } from '../core'
import { PermixNotReadyError, PermixRuleNotDefinedError } from '../core'
import type { PermixCheckError, PermixService } from './permix'
import { createPermix } from './permix'

interface Post {
  id: string
  authorId: string
}

type PermissionsDefinition = ValidateDefinition<{
  post: ['create', 'read', 'update']
  user: ['delete']
}>

type PostWithData = ValidateDefinition<{
  post: [{ name: 'create'; type: Post }]
}>

function causeOf<A, E>(exit: Exit.Exit<A, E>): Cause.Cause<E> {
  if (Exit.isSuccess(exit)) {
    throw new Error('Expected the program to fail')
  }
  return exit.cause
}

describe(createPermix, () => {
  it('should allow access when permission is granted', async () => {
    const permix = createPermix<PermissionsDefinition>()

    const program = Effect.gen(function* program() {
      return yield* permix.check('post.create')
    })

    const result = await Effect.runPromise(
      program.pipe(
        Effect.provide(
          permix.layer({
            post: { create: true, read: false, update: false },
            user: { delete: false },
          })
        )
      )
    )

    expect(result).toBe(true)
  })

  it('should deny access when permission is not granted', async () => {
    const permix = createPermix<PermissionsDefinition>()

    const program = Effect.gen(function* program() {
      return yield* permix.check('post.create')
    })

    const result = await Effect.runPromise(
      program.pipe(
        Effect.provide(
          permix.layer({
            post: { create: false, read: false, update: false },
            user: { delete: false },
          })
        )
      )
    )

    expect(result).toBe(false)
  })

  it('should work with layerSetup and dynamic rules from another service', async () => {
    const permix = createPermix<PermissionsDefinition>()

    interface User {
      id: string
      role: 'admin' | 'member'
    }
    class CurrentUser extends Context.Service<CurrentUser, User>()(
      'CurrentUser'
    ) {}

    const PermixLive = permix.layerSetup(
      Effect.gen(function* PermixLive() {
        const user = yield* CurrentUser
        return {
          post: {
            create: user.role === 'admin',
            read: true,
            update: user.role === 'admin',
          },
          user: { delete: user.role === 'admin' },
        }
      })
    )

    const program = Effect.gen(function* program() {
      return {
        create: yield* permix.check('post.create'),
        read: yield* permix.check('post.read'),
        delete: yield* permix.check('user.delete'),
      }
    })

    const adminResult = await Effect.runPromise(
      program.pipe(
        Effect.provide(PermixLive),
        Effect.provideService(CurrentUser, { id: '1', role: 'admin' })
      )
    )

    expect(adminResult).toStrictEqual({
      create: true,
      read: true,
      delete: true,
    })

    const memberResult = await Effect.runPromise(
      program.pipe(
        Effect.provide(PermixLive),
        Effect.provideService(CurrentUser, { id: '2', role: 'member' })
      )
    )

    expect(memberResult).toStrictEqual({
      create: false,
      read: true,
      delete: false,
    })
  })

  it('should pass data through to a rule callback', async () => {
    const permix = createPermix<PostWithData>()

    const program = Effect.gen(function* program() {
      return yield* permix.check('post.create', { id: 'a', authorId: '1' })
    })

    const result = await Effect.runPromise(
      program.pipe(
        Effect.provide(
          permix.layer({
            post: { create: (post?: Post) => post?.authorId === '1' },
          })
        )
      )
    )

    expect(result).toBe(true)

    const denied = await Effect.runPromise(
      program.pipe(
        Effect.provide(
          permix.layer({
            post: { create: (post?: Post) => post?.authorId === '999' },
          })
        )
      )
    )

    expect(denied).toBe(false)
  })

  it('should work with checker callback form', async () => {
    const permix = createPermix<PermissionsDefinition>()

    const program = Effect.gen(function* program() {
      return yield* permix.check((c) => c('post.create') && c('post.read'))
    })

    const result = await Effect.runPromise(
      program.pipe(
        Effect.provide(
          permix.layer({
            post: { create: true, read: true, update: false },
            user: { delete: false },
          })
        )
      )
    )

    expect(result).toBe(true)

    const denied = await Effect.runPromise(
      program.pipe(
        Effect.provide(
          permix.layer({
            post: { create: true, read: false, update: false },
            user: { delete: false },
          })
        )
      )
    )

    expect(denied).toBe(false)
  })

  it('should dehydrate permissions', async () => {
    const permix = createPermix<PermissionsDefinition>()

    const program = Effect.gen(function* program() {
      return yield* permix.dehydrate()
    })

    const result = await Effect.runPromise(
      program.pipe(
        Effect.provide(
          permix.layer({
            post: { create: true, read: false, update: true },
            user: { delete: false },
          })
        )
      )
    )

    expect(result).toStrictEqual({
      post: { create: true, read: false, update: true },
      user: { delete: false },
    })
  })

  it('should work with template', async () => {
    const permix = createPermix<PermissionsDefinition>()

    const adminTemplate = permix.template({
      post: { create: true, read: true, update: true },
      user: { delete: true },
    })

    const program = Effect.gen(function* program() {
      return yield* permix.check('post.create')
    })

    const result = await Effect.runPromise(
      program.pipe(Effect.provide(permix.layer(adminTemplate())))
    )

    expect(result).toBe(true)
  })

  it('should let two instances with different ids coexist', async () => {
    const admin = createPermix<PermissionsDefinition, 'admin'>({ id: 'admin' })
    const guest = createPermix<PermissionsDefinition, 'guest'>({ id: 'guest' })

    const program = Effect.gen(function* program() {
      return {
        adminCreate: yield* admin.check('post.create'),
        guestCreate: yield* guest.check('post.create'),
      }
    })

    const result = await Effect.runPromise(
      program.pipe(
        Effect.provide(
          admin.layer({
            post: { create: true, read: true, update: true },
            user: { delete: true },
          })
        ),
        Effect.provide(
          guest.layer({
            post: { create: false, read: true, update: false },
            user: { delete: false },
          })
        )
      )
    )

    expect(result).toStrictEqual({ adminCreate: true, guestCreate: false })
  })

  it('should assign unique ids by default', () => {
    const a = createPermix<PermissionsDefinition>()
    const b = createPermix<PermissionsDefinition>()

    expect(a.id).not.toBe(b.id)
  })

  it('should setup rules at runtime starting from an empty layer', async () => {
    const permix = createPermix<PermissionsDefinition>()

    const program = Effect.gen(function* program() {
      const before = yield* permix.isReady()

      yield* permix.setup({
        post: { create: true, read: true, update: false },
        user: { delete: false },
      })

      const after = yield* permix.isReady()
      const canCreate = yield* permix.check('post.create')

      return { before, after, canCreate }
    })

    const result = await Effect.runPromise(
      program.pipe(Effect.provide(permix.layer()))
    )

    expect(result).toStrictEqual({
      before: false,
      after: true,
      canCreate: true,
    })
  })

  it('should hydrate from a dehydrated state', async () => {
    const permix = createPermix<PermissionsDefinition>()

    const program = Effect.gen(function* program() {
      yield* permix.hydrate({
        post: { create: true, read: false, update: true },
        user: { delete: false },
      })

      return {
        canCreate: yield* permix.check('post.create'),
        canRead: yield* permix.check('post.read'),
      }
    })

    const result = await Effect.runPromise(
      program.pipe(Effect.provide(permix.layer()))
    )

    expect(result).toStrictEqual({ canCreate: true, canRead: false })
  })

  it('should read the current rules with getRules', async () => {
    const permix = createPermix<PermissionsDefinition>()

    const rules = {
      post: { create: true, read: true, update: false },
      user: { delete: false },
    }

    const program = Effect.gen(function* program() {
      const empty = yield* permix.getRules()
      yield* permix.setup(rules)
      const current = yield* permix.getRules()
      return { empty, current }
    })

    const result = await Effect.runPromise(
      program.pipe(Effect.provide(permix.layer()))
    )

    expect(result.empty).toBeNull()
    expect(result.current).toStrictEqual(rules)
  })

  it('should resolve isReadyAsync once setup runs', async () => {
    const permix = createPermix<PermissionsDefinition>()

    const program = Effect.gen(function* program() {
      yield* permix.setup({
        post: { create: true, read: true, update: true },
        user: { delete: true },
      })
      yield* permix.isReadyAsync()
      return yield* permix.check('post.create')
    })

    const result = await Effect.runPromise(
      program.pipe(Effect.provide(permix.layer()))
    )

    expect(result).toBe(true)
  })

  it('should type the error channel of hydrate as never', () => {
    const permix = createPermix<PermissionsDefinition>()

    const hydrated = permix
      .hydrate({
        post: { create: true, read: false, update: false },
        user: { delete: false },
      })
      .pipe(Effect.provide(permix.layer()))

    expectTypeOf(hydrated).toEqualTypeOf<Effect.Effect<void>>()
  })

  it('should surface PermixNotReadyError when dehydrate is called before setup', async () => {
    const permix = createPermix<PermissionsDefinition>()

    const error = await Effect.runPromise(
      Effect.flip(permix.dehydrate().pipe(Effect.provide(permix.layer())))
    )

    expect(error).toBeInstanceOf(PermixNotReadyError)
  })

  it('should surface PermixNotReadyError when check is called before setup', async () => {
    const permix = createPermix<PermissionsDefinition>()

    const error = await Effect.runPromise(
      Effect.flip(
        permix.check('post.create').pipe(Effect.provide(permix.layer()))
      )
    )

    expect(error).toBeInstanceOf(PermixNotReadyError)
  })

  it('should surface PermixRuleNotDefinedError when rule path is not in rules', async () => {
    const permix = createPermix<PermissionsDefinition>()

    const error = await Effect.runPromise(
      Effect.flip(
        // @ts-expect-error -- unknown paths must fail at runtime
        permix.check('nonexistent.create').pipe(
          Effect.provide(
            permix.layer({
              post: { create: true, read: false, update: false },
              user: { delete: false },
            })
          )
        )
      )
    )

    expect(error).toBeInstanceOf(PermixRuleNotDefinedError)
  })

  it('should return the check result from checkOrDie', async () => {
    const permix = createPermix<PermissionsDefinition>()

    const result = await Effect.runPromise(
      permix.checkOrDie('post.create').pipe(
        Effect.provide(
          permix.layer({
            post: { create: true, read: false, update: false },
            user: { delete: false },
          })
        )
      )
    )

    expect(result).toBe(true)
    expectTypeOf(permix.checkOrDie('post.create')).toEqualTypeOf<
      Effect.Effect<boolean, never, PermixService<PermissionsDefinition>>
    >()
  })

  it('should die with PermixNotReadyError when checkOrDie is called before setup', async () => {
    const permix = createPermix<PermissionsDefinition>()

    const exit = await Effect.runPromiseExit(
      permix.checkOrDie('post.create').pipe(Effect.provide(permix.layer()))
    )

    expect(Exit.isFailure(exit) && Cause.squash(exit.cause)).toBeInstanceOf(
      PermixNotReadyError
    )
  })

  it('should fire a hook when setup runs', async () => {
    const permix = createPermix<PermissionsDefinition>()

    let called = 0

    const program = Effect.gen(function* program() {
      yield* permix.hook('setup', () => {
        called++
      })

      yield* permix.setup({
        post: { create: true, read: true, update: true },
        user: { delete: true },
      })
    })

    await Effect.runPromise(program.pipe(Effect.provide(permix.layer())))

    expect(called).toBe(1)
  })

  it('should turn a throwing rule callback into a defect, not a failure', async () => {
    const permix = createPermix<PostWithData>()
    const boom = new Error('boom')

    const program = permix.check('post.create', { id: 'a', authorId: '1' })

    expectTypeOf(program).toEqualTypeOf<
      Effect.Effect<boolean, PermixCheckError, PermixService<PostWithData>>
    >()

    const exit = await Effect.runPromiseExit(
      program.pipe(
        Effect.provide(
          permix.layer({
            post: {
              create: () => {
                throw boom
              },
            },
          })
        )
      )
    )

    const cause = causeOf(exit)
    expect(Cause.hasDies(cause)).toBe(true)
    expect(Cause.hasFails(cause)).toBe(false)
    expect(Cause.squash(cause)).toBe(boom)
  })

  it('should turn a throwing hook into a defect', async () => {
    const permix = createPermix<PermissionsDefinition>()
    const boom = new Error('boom')

    const program = Effect.gen(function* program() {
      yield* permix.hook('check', () => {
        throw boom
      })
      return yield* permix.check('post.create')
    })

    const exit = await Effect.runPromiseExit(
      program.pipe(
        Effect.provide(
          permix.layer({
            post: { create: true, read: true, update: true },
            user: { delete: true },
          })
        )
      )
    )

    const cause = causeOf(exit)
    expect(Cause.hasDies(cause)).toBe(true)
    expect(Cause.hasFails(cause)).toBe(false)
    expect(Cause.squash(cause)).toBe(boom)
  })

  it('should keep an unknown rule path as a typed failure', async () => {
    const permix = createPermix<PermissionsDefinition>()

    const exit = await Effect.runPromiseExit(
      // @ts-expect-error -- unknown paths must fail at runtime
      permix.check('nonexistent.create').pipe(
        Effect.provide(
          permix.layer({
            post: { create: true, read: false, update: false },
            user: { delete: false },
          })
        )
      )
    )

    const cause = causeOf(exit)
    expect(Cause.hasFails(cause)).toBe(true)
    expect(Cause.hasDies(cause)).toBe(false)
    expect(Cause.squash(cause)).toBeInstanceOf(PermixRuleNotDefinedError)
  })

  it('should recover from a missing rule with catchTag', async () => {
    const permix = createPermix<PermissionsDefinition>()

    const program = permix.check('post.create').pipe(
      Effect.catchTag('PermixRuleNotDefinedError', () => Effect.succeed(false)),
      Effect.catchTag('PermixNotReadyError', () => Effect.succeed(false))
    )

    expectTypeOf(program).toEqualTypeOf<
      Effect.Effect<boolean, never, PermixService<PermissionsDefinition>>
    >()

    const notReady = await Effect.runPromise(
      program.pipe(Effect.provide(permix.layer()))
    )

    expect(notReady).toBe(false)

    const path = await Effect.runPromise(
      Effect.flip(
        // @ts-expect-error -- unknown paths must fail at runtime
        permix.check('nonexistent.create').pipe(
          Effect.map(() => ''),
          Effect.catchTag('PermixRuleNotDefinedError', (error) =>
            Effect.fail(error.path)
          ),
          Effect.provide(
            permix.layer({
              post: { create: true, read: false, update: false },
              user: { delete: false },
            })
          )
        )
      )
    )

    expect(path).toBe('nonexistent.create')
  })

  it('should require a layer per literal id at compile time', async () => {
    const admin = createPermix<PermissionsDefinition, 'admin'>({ id: 'admin' })
    const guest = createPermix<PermissionsDefinition, 'guest'>({ id: 'guest' })

    const program = Effect.gen(function* program() {
      return {
        admin: yield* admin.check('post.create'),
        guest: yield* guest.check('post.create'),
      }
    })

    const adminOnly = program.pipe(
      Effect.provide(
        admin.layer({
          post: { create: true, read: true, update: true },
          user: { delete: true },
        })
      )
    )

    expectTypeOf(adminOnly).toEqualTypeOf<
      Effect.Effect<
        { admin: boolean; guest: boolean },
        PermixCheckError,
        PermixService<PermissionsDefinition, 'guest'>
      >
    >()

    // @ts-expect-error -- the guest layer is missing
    const exit = await Effect.runPromiseExit(adminOnly)

    expect(Exit.isFailure(exit)).toBe(true)
  })

  it('should not let an unbranded layer satisfy a branded instance', () => {
    const branded = createPermix<PermissionsDefinition, 'admin'>({
      id: 'admin',
    })
    const unbranded = createPermix<PermissionsDefinition>()

    const provided = branded
      .check('post.create')
      .pipe(Effect.provide(unbranded.layer()))

    expectTypeOf(provided).toEqualTypeOf<
      Effect.Effect<
        boolean,
        PermixCheckError,
        PermixService<PermissionsDefinition, 'admin'>
      >
    >()
  })

  it('should require the runtime id when a literal id type is given', () => {
    // @ts-expect-error -- a literal id type needs the matching runtime id
    createPermix<PermissionsDefinition, 'admin'>()
    // @ts-expect-error -- the runtime id must match the literal id type
    createPermix<PermissionsDefinition, 'admin'>({ id: 'guest' })

    expect(
      createPermix<PermissionsDefinition, 'admin'>({ id: 'admin' }).id
    ).toBe('admin')
  })

  it('should expose a _tag on Permix errors', () => {
    expect(new PermixNotReadyError()._tag).toBe('PermixNotReadyError')
    expect(new PermixRuleNotDefinedError('a.b')._tag).toBe(
      'PermixRuleNotDefinedError'
    )
  })
})
