import type { Definition } from './definitions'
import { PermixNotReadyError, PermixRuleNotDefinedError } from './errors'
import type {
  CheckerFn,
  DataAtPath,
  RulesPaths,
  SpecialPath,
  SpecialSymbol,
} from './permix'
import type { Rules } from './rules'

export type CheckArgs<D extends Definition> =
  | {
      [P in RulesPaths<D>]: [path: P, ...data: DataAtPath<D, P>]
    }[RulesPaths<D>]
  | [special: SpecialPath<D>]
  | [callback: (c: CheckerFn<D>) => boolean]

type Rule = Rules<any> | boolean | ((data?: unknown) => boolean)

function isSpecialSymbol(value: unknown): value is SpecialSymbol {
  return value === '~any' || value === '~all'
}

/**
 * Invoke a rule with no check data, treating a thrown error as `false`.
 *
 * `~any`/`~all` aggregation and `dehydrate()` evaluate every rule without an
 * entity. Entity-required validators (e.g. `post => post.authorId === id`)
 * throw on `undefined`, so we treat that as a denied permission instead of
 * letting the whole operation crash.
 */
export function callRuleWithoutData(rule: () => unknown): boolean {
  try {
    return Boolean(rule())
  } catch {
    return false
  }
}

function resolve(rules: Rules<any>, parts: string[], path: string): Rule {
  let rule: Rule = rules
  for (const part of parts) {
    if (!rule || typeof rule !== 'object' || !Object.hasOwn(rule, part)) {
      throw new PermixRuleNotDefinedError(path)
    }
    rule = (rule as Record<string, Rule>)[part]
  }
  return rule
}

function walk(rules: Rules<any>, path: unknown, data: unknown): boolean {
  if (typeof path !== 'string') {
    throw new PermixRuleNotDefinedError(String(path))
  }

  const parts = path.split('.')
  const last = parts.at(-1)

  if (isSpecialSymbol(last)) {
    const out: boolean[] = []
    const visit = (rule: Rule) => {
      if (typeof rule === 'boolean') {
        return void out.push(rule)
      }
      if (typeof rule === 'function') {
        return void out.push(callRuleWithoutData(rule))
      }
      for (const value of Object.values(rule)) {
        visit(value)
      }
    }
    const prefix = parts.slice(0, -1)
    visit(resolve(rules, prefix, prefix.join('.')))
    return last === '~all' ? out.every(Boolean) : out.some(Boolean)
  }

  const rule = resolve(rules, parts, path)

  if (typeof rule === 'boolean') {
    return rule
  }
  if (typeof rule === 'function') {
    return Boolean(rule(data))
  }

  throw new PermixRuleNotDefinedError(path)
}

export function createCheck<D extends Definition>(
  rules: Rules<D> | null | (() => Rules<D> | null)
) {
  return (...args: CheckArgs<D>): boolean => {
    const r = typeof rules === 'function' ? rules() : rules

    if (!r) {
      throw new PermixNotReadyError()
    }

    if (typeof args[0] === 'function') {
      return Boolean(
        args[0]((path, ...data) => walk(r, path, (data as unknown[])[0]))
      )
    }

    return walk(r, args[0], args[1])
  }
}

export interface CheckContext<D extends Definition> {
  path: RulesPaths<D> | SpecialPath<D> | null
  data?: unknown
}

export function createCheckContext<D extends Definition>(
  ...params: CheckArgs<D>
): CheckContext<D> {
  const first = params[0]

  if (typeof first === 'function') {
    return { path: null }
  }

  const last = first.split('.').pop()
  if (isSpecialSymbol(last)) {
    return { path: first }
  }

  return { path: first, data: params[1] }
}
