// Structural h3 helpers for h3 v1 and v2. `#imports` breaks with Nitro
// auto-imports off (default for `compatibilityVersion: 5`; Nuxt only injects
// into `<package>/dist/runtime`); importing `h3` would pin one major.

/**
 * Expected HTTP error (sent without logging as a crash). h3 v1: `__h3_error__`
 * + `statusCode`; h3 v2: `name === 'HTTPError'` + `status`, `toJSON()`.
 */
class HTTPError extends Error {
  static __h3_error__ = true

  override name = 'HTTPError'
  // Writable: error handlers may normalise them in place.
  status: number
  statusCode: number
  statusText: string
  statusMessage: string
  unhandled = false
  fatal = false

  constructor(status: number, message: string) {
    super(message)
    this.status = status
    this.statusCode = status
    this.statusText = message
    this.statusMessage = message
  }

  toJSON() {
    return {
      status: this.status,
      statusText: this.statusText,
      message: this.message,
    }
  }
}

export function createHttpError(status: number, message: string): Error {
  return new HTTPError(status, message)
}

/** Flag for h3 v1; v2 accepts plain functions. */
export function defineHandler<T extends (event: any) => unknown>(handler: T) {
  return Object.assign(handler, { __is_handler__: true as const })
}

export function setHeader(event: any, name: string, value: string): void {
  if (event.res?.headers?.set) {
    // h3 v2
    event.res.headers.set(name, value)
  } else {
    // h3 v1
    event.node?.res?.setHeader(name, value)
  }
}
