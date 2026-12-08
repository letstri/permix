// Structural stand-ins for the few h3 helpers the server runtime needs.
//
// Importing them from `#imports` breaks when Nitro auto-imports are off (the
// default for `compatibilityVersion: 5`), because Nuxt only injects them into
// `<package>/dist/runtime`. Importing `h3` directly would tie the package to
// one h3 major. These work with h3 v1 and v2.

/**
 * An error h3 turns into a response with this status: v1 reads `statusCode`,
 * v2 reads `status`.
 */
export function createHttpError(status: number, message: string) {
  return Object.assign(new Error(message), {
    status,
    statusCode: status,
    statusMessage: message,
    statusText: message,
  })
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
