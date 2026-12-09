import { callRuleWithoutData } from './check'
import type { Action, ActionName, Definition } from './definitions'

type ActionRule<A extends Action> = A extends { type: infer T; required: true }
  ? (data: T) => boolean
  : A extends { type: infer T }
    ? ((data?: T) => boolean) | boolean
    : boolean | (() => boolean)

/** Rules for `permix.setup()`: mirrors `D`; each leaf is `boolean` or `(data) => boolean`. */
export type Rules<D extends Definition> = D extends readonly Action[]
  ? { [E in D[number] as ActionName<E>]: ActionRule<E> }
  : { [K in keyof D]: D[K] extends Definition ? Rules<D[K]> : never }

/** JSON-safe {@link Rules} with boolean leaves, from `dehydrate()` / for `hydrate()`. */
export type DehydratedState<D extends Definition> = D extends readonly Action[]
  ? { [E in D[number] as ActionName<E>]: boolean }
  : {
      [K in keyof D & string]: D[K] extends Definition
        ? DehydratedState<D[K]>
        : never
    }

/** Collapse rules to booleans. Function rules are called with no data; ones that throw become `false`. */
export function dehydrateRules(node: unknown): unknown {
  if (typeof node === 'boolean') {
    return node
  }
  if (typeof node === 'function') {
    return callRuleWithoutData(node as () => unknown)
  }
  if (node && typeof node === 'object') {
    return Object.fromEntries(
      Object.entries(node).map(([key, value]) => [key, dehydrateRules(value)])
    )
  }
  return node
}

/** Rebuild {@link Rules} from {@link DehydratedState} (booleans only). */
export function hydrateRules<D extends Definition>(
  state: DehydratedState<D>
): Rules<D> {
  return Object.fromEntries(
    Object.entries(state).map(([key, value]) => [
      key,
      value && typeof value === 'object'
        ? hydrateRules(value as DehydratedState<Definition>)
        : value === true,
    ])
  ) as Rules<D>
}

/** Identity helper to declare typed {@link Rules} separately from `setup()`. */
export function createRules<D extends Definition>(rules: Rules<D>): Rules<D> {
  return rules
}
