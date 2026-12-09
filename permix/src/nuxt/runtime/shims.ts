// Virtual modules provided by Nuxt / Nitro and by the Permix module at build
// time. Declared loosely here so the runtime compiles inside the package.
//
// A `.ts` script, not `.d.ts`: `scripts/build-svelte.ts` deletes every `.d.ts`
// under `src/`. Nothing imports it, so it never reaches `dist`.

// oxlint-disable-next-line no-unused-vars -- merges into the global `ImportMeta`
interface ImportMeta {
  readonly server: boolean
  readonly client: boolean
  readonly prerender: boolean
  readonly dev: boolean
}

declare module '#imports' {
  export { computed, defineComponent, shallowRef, triggerRef } from 'vue'

  export const defineNuxtPlugin: <T>(plugin: T) => T
  export const defineNuxtRouteMiddleware: <T>(middleware: T) => T
  export const useNuxtApp: () => any
  export const useRequestEvent: () => any
  export const useRequestURL: () => URL
  export const useRuntimeConfig: () => any
  export const getRouteRules: (options: { path: string }) => Record<string, any>
  export const navigateTo: (to: string) => any
  export const showError: (error: unknown) => any
  export const abortNavigation: (error?: unknown) => any
  export const createError: (input: {
    statusCode: number
    statusMessage?: string
    fatal?: boolean
  }) => Error

  export const defineNitroPlugin: <T>(plugin: T) => T
  export const defineEventHandler: <T>(handler: T) => T
  export const setResponseHeader: (
    event: any,
    name: string,
    value: string
  ) => void
}

declare module '#permix/instances' {
  export const instances: Record<
    string,
    { rules: (context: any) => Record<string, any> }
  >
}

declare module '#permix/config' {
  export const endpoint: string
}

declare module '#permix/server' {
  const resolveContext: ((event: any) => unknown | Promise<unknown>) | undefined
  export default resolveContext
}
