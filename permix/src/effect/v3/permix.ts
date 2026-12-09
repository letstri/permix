import { Context, Effect, Layer } from 'effect-v3'

import {
  createPermix as createPermixCore,
  createTemplate,
  PermixError,
  PermixNotReadyError,
  PermixRuleNotDefinedError,
} from '../../core'
import type { CheckArgs } from '../../core/check'
import type { Definition } from '../../core/definitions'
import type {
  DehydratedState,
  Permix as PermixCore,
  PermixHooks,
  Rules,
  RulesPaths,
} from '../../core/permix'

export interface PermixOptions<Id extends string = string> {
  /**
   * Key of the Effect Context service. Defaults to a unique string so multiple
   * `createPermix` calls produce isolated instances at runtime.
   *
   * Pass the same literal as the second type argument
   * (`createPermix<Definition, 'admin'>({ id: 'admin' })`) to also brand the
   * service type, so a missing layer for this instance is a compile error.
   */
  id?: Id
}

declare const PermixServiceTypeId: unique symbol

/**
 * Context identifier (the `R` requirement) of a Permix instance. Branded by
 * definition and instance `id`, so instances created with distinct literal
 * ids require distinct layers at compile time. Instances without a literal id
 * share `PermixService<D, string>`.
 */
export interface PermixService<
  D extends Definition,
  Id extends string = string,
> {
  readonly [PermixServiceTypeId]: {
    readonly definition: (_: D) => D
    readonly id: (_: Id) => Id
  }
}

/** Errors `check` can fail with; anything else thrown becomes a defect. */
export type PermixCheckError = PermixNotReadyError | PermixRuleNotDefinedError

function isCheckError(error: unknown): error is PermixCheckError {
  return (
    error instanceof PermixNotReadyError ||
    error instanceof PermixRuleNotDefinedError
  )
}

function isNotReadyError(error: unknown): error is PermixNotReadyError {
  return error instanceof PermixNotReadyError
}

/**
 * Run a core call: expected Permix errors become typed failures, any other
 * throw (user rule callbacks, hooks) becomes a defect.
 */
function attempt<A, E>(
  evaluate: () => A,
  isExpected: (error: unknown) => error is E
): Effect.Effect<A, E> {
  try {
    return Effect.succeed(evaluate())
  } catch (error) {
    return isExpected(error) ? Effect.fail(error) : Effect.die(error)
  }
}

function assertEffectMajor() {
  if (
    typeof (Context as { readonly GenericTag?: unknown }).GenericTag !==
    'function'
  ) {
    throw new PermixError(
      '"permix/effect/v3" requires Effect 3 (`Context.GenericTag` is missing). On Effect 4, import from "permix/effect" instead.'
    )
  }
}

let counter = 0

/**
 * Create an Effect-compatible Permix factory.
 *
 * Returns a Context `Tag`, Layer constructors, and Effect-returning
 * helpers that you can use in any Effect program — server or client.
 *
 * @link https://permix.letstri.dev/docs/integrations/effect
 */
export function createPermix<
  D extends Definition,
  const Id extends string = string,
>(
  ...args: string extends Id
    ? [options?: PermixOptions]
    : [options: PermixOptions<Id> & { id: Id }]
) {
  assertEffectMajor()

  const options: PermixOptions = (args as [PermixOptions?])[0] ?? {}
  const id = (options.id ?? `permix/effect#${counter++}`) as Id

  type Service = PermixService<D, Id>

  const Tag = Context.GenericTag<Service, PermixCore<D>>(id)

  function layer(rules?: Rules<D>): Layer.Layer<Service> {
    return Layer.sync(Tag, () => createPermixCore<D>(rules))
  }

  function layerSetup<E, R>(
    rules: Effect.Effect<Rules<D>, E, R>
  ): Layer.Layer<Service, E, R> {
    return Layer.effect(
      Tag,
      Effect.map(rules, (r) => createPermixCore<D>(r))
    )
  }

  function setup(rules: Rules<D>): Effect.Effect<void, never, Service> {
    return Effect.map(Tag, (instance) => {
      instance.setup(rules)
    })
  }

  function check(
    ...checkArgs: CheckArgs<D>
  ): Effect.Effect<boolean, PermixCheckError, Service> {
    return Effect.flatMap(Tag, (instance) =>
      attempt(() => instance.check(...checkArgs), isCheckError)
    )
  }

  function checkOrDie(
    ...checkArgs: CheckArgs<D>
  ): Effect.Effect<boolean, never, Service> {
    return Effect.orDie(check(...checkArgs))
  }

  function dehydrate(): Effect.Effect<
    DehydratedState<D>,
    PermixNotReadyError,
    Service
  > {
    return Effect.flatMap(Tag, (instance) =>
      attempt(() => instance.dehydrate(), isNotReadyError)
    )
  }

  function hydrate(
    state: DehydratedState<D>
  ): Effect.Effect<void, never, Service> {
    return Effect.map(Tag, (instance) => {
      instance.hydrate(state)
    })
  }

  function isReady(): Effect.Effect<boolean, never, Service> {
    return Effect.map(Tag, (instance) => instance.isReady())
  }

  function isReadyAsync(): Effect.Effect<void, never, Service> {
    return Effect.flatMap(Tag, (instance) =>
      Effect.promise(() => instance.isReadyAsync())
    )
  }

  function getRules(): Effect.Effect<Rules<D> | null, never, Service> {
    return Effect.map(Tag, (instance) => instance.getRules())
  }

  function hook<K extends keyof PermixHooks<D>>(
    name: K,
    fn: PermixHooks<D>[K]
  ): Effect.Effect<() => void, never, Service> {
    return Effect.map(Tag, (instance) => instance.hook(name, fn))
  }

  function hookOnce<K extends keyof PermixHooks<D>>(
    name: K,
    fn: PermixHooks<D>[K]
  ): Effect.Effect<void, never, Service> {
    return Effect.map(Tag, (instance) => {
      instance.hookOnce(name, fn)
    })
  }

  function template<T = void>(rules: Rules<D> | ((param: T) => Rules<D>)) {
    return createTemplate<D, T>(rules)
  }

  return {
    Tag,
    layer,
    layerSetup,
    setup,
    check,
    checkOrDie,
    dehydrate,
    hydrate,
    isReady,
    isReadyAsync,
    getRules,
    hook,
    hookOnce,
    template,
    id,
    $inferDefinition: undefined as unknown as D,
    $inferPath: undefined as unknown as RulesPaths<D>,
  }
}

export type EffectPermix<
  D extends Definition,
  Id extends string = string,
> = ReturnType<typeof createPermix<D, Id>>
