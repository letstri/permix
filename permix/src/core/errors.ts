export class PermixError extends Error {
  /**
   * Discriminator for tagged-error APIs such as Effect's `catchTag`. Each
   * subclass narrows it to its own class name.
   */
  readonly _tag: string = 'PermixError'

  constructor(message: string) {
    super(`[Permix]: ${message}`)
    this.name = 'PermixError'
  }
}

export class PermixNotReadyError extends PermixError {
  override readonly _tag = 'PermixNotReadyError' as const

  constructor() {
    super('Call setup() before using check() or dehydrate().')
    this.name = 'PermixNotReadyError'
  }
}

export class PermixRuleNotDefinedError extends PermixError {
  override readonly _tag = 'PermixRuleNotDefinedError' as const
  path: string

  constructor(path: string) {
    super(`Rule "${path}" is not defined.`)
    this.name = 'PermixRuleNotDefinedError'
    this.path = path
  }
}

export class PermixNotFoundError extends PermixError {
  override readonly _tag = 'PermixNotFoundError' as const
  key?: string | symbol

  constructor(key?: string | symbol) {
    super('Instance not found. Please setup the permix instance first.')
    this.name = 'PermixNotFoundError'
    this.key = key
  }
}

export class PermixForbiddenError extends PermixError {
  override readonly _tag = 'PermixForbiddenError' as const
  /** HTTP status, read by frameworks (e.g. TanStack Start) to answer `403`. */
  readonly status = 403

  constructor() {
    super('Forbidden.')
    this.name = 'PermixForbiddenError'
  }
}
