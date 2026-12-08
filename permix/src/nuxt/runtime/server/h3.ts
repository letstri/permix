// Structural stand-ins for the few h3 helpers the server runtime needs.
//
// Importing them from `#imports` breaks when Nitro auto-imports are off (the
// default for `compatibilityVersion: 5`), because Nuxt only injects them into
// `<package>/dist/runtime`. Importing `h3` directly would tie the package to
// one h3 major. These work with h3 v1 and v2.

/**
 * An expected HTTP error, so h3 sends its status without logging it as an
 * unhandled crash. h3 v1 recognises it by the `__h3_error__` static and reads
 * `statusCode`; h3 v2 by `name === 'HTTPError'` and reads `status` and
 * `toJSON()`.
 */
class HTTPError extends Error {
  static __h3_error__ = true

  override name = 'HTTPError'
  // Plain writable fields: error handlers may normalise them in place.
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

/** h3 v1 recognises handlers by this flag; v2 accepts plain functions. */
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
