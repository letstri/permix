import { existsSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export interface ModuleOptions {
  /**
   * Route that returns the request context for pages whose HTML is shared
   * between users (`prerender`, `swr`, `isr`, `cache`, `ssr: false`).
   *
   * @default '/_permix'
   */
  endpoint?: string
}

interface LayerLike {
  config: {
    rootDir: string
    serverDir?: string
    dir?: { shared?: string }
  }
}

/** The subset of the Nuxt instance the module touches. Kept structural so the
 * package needs no `@nuxt/kit` / `@nuxt/schema` dependency. */
interface NuxtLike {
  _version?: string
  options: {
    rootDir: string
    srcDir?: string
    buildDir: string
    serverDir: string
    dir?: { shared?: string }
    _layers?: LayerLike[]
    alias: Record<string, string>
    plugins: (string | { src: string; mode?: string })[]
    build: { transpile: (string | RegExp)[]; templates: any[] }
    permix?: ModuleOptions
  }
  hook: (name: string, fn: (...args: any[]) => any) => void
  callHook?: (name: string, ...args: any[]) => any
}

const EXTENSIONS = ['.ts', '.mts', '.js', '.mjs']

const MIN_NUXT = [3, 16] as const

/**
 * Files in `shared/permix/` that are not instances: declarations, tests, and
 * `_`-prefixed helpers.
 */
export function isInstanceFile(file: string): boolean {
  const ext = path.extname(file)
  return (
    EXTENSIONS.includes(ext) &&
    !file.startsWith('_') &&
    !/\.d\.[cm]?ts$/.test(file) &&
    !/\.(test|spec)\.[cm]?[jt]s$/.test(file)
  )
}

/** `3.16.0`, `4.0.0-alpha.1`, `3.16.0-29123.abc` → whether it is at least the minimum. */
export function isSupportedNuxt(version: string): boolean {
  const [major = 0, minor = 0] = version
    .replace(/^v/, '')
    .split('.')
    .map((part) => Math.trunc(Number(part)) || 0)
  return major > MIN_NUXT[0] || (major === MIN_NUXT[0] && minor >= MIN_NUXT[1])
}

const SERVER_UTILS = [
  'definePermixContext',
  'getPermix',
  'getPermixContext',
  'requirePermission',
]

/** `api/_permix`, `/api/_permix/` → `/api/_permix` */
export function normalizeEndpoint(endpoint: string): string {
  return `/${endpoint.replaceAll(/^\/+|\/+$/g, '')}`
}

/**
 * Nuxt module. Register with `modules: ['permix/nuxt']`.
 *
 * @link https://permix.letstri.dev/docs/integrations/nuxt
 */
export default function permixModule(
  inlineOptions: ModuleOptions | undefined,
  nuxt: NuxtLike
) {
  const { basename, dirname, extname, join, relative, resolve } = path

  // `defineNuxtModule` would check `compatibility`; this module is a plain
  // function to avoid depending on `@nuxt/kit`.
  if (nuxt._version && !isSupportedNuxt(nuxt._version)) {
    throw new Error(
      `[permix] permix/nuxt requires Nuxt >=${MIN_NUXT.join('.')}.0, found ${nuxt._version}.`
    )
  }
  const options = {
    ...nuxt.options.permix,
    ...inlineOptions,
    // An explicit `endpoint: undefined` must not override the default.
    endpoint:
      inlineOptions?.endpoint ?? nuxt.options.permix?.endpoint ?? '/_permix',
  }
  const endpoint = normalizeEndpoint(options.endpoint)

  const runtimeDir = fileURLToPath(new URL('runtime', import.meta.url))
  const runtime = (file: string) => join(runtimeDir, file)

  const findFile = (base: string) =>
    EXTENSIONS.map((ext) => base + ext).find((file) => existsSync(file))

  // The project comes first in `_layers`, so its files win over extended
  // layers' files of the same name.
  const layers: LayerLike['config'][] = nuxt.options._layers?.map(
    (layer) => layer.config
  ) ?? [{ rootDir: nuxt.options.rootDir, dir: nuxt.options.dir }]

  const sharedDirs = layers.map((layer) =>
    resolve(layer.rootDir, layer.dir?.shared ?? 'shared')
  )
  const serverDirs = [
    nuxt.options.serverDir,
    ...layers.map((layer) =>
      resolve(layer.rootDir, layer.serverDir ?? 'server')
    ),
  ]

  function scanLayer(sharedDir: string) {
    const found = new Map<string, string>()

    const single = findFile(join(sharedDir, 'permix'))
    if (single) {
      found.set('default', single)
    }

    const dir = join(sharedDir, 'permix')
    if (existsSync(dir)) {
      for (const file of readdirSync(dir)) {
        if (!isInstanceFile(file)) {
          continue
        }
        const base = basename(file, extname(file))
        const name = base === 'index' ? 'default' : base
        const existing = found.get(name)
        if (existing) {
          throw new Error(
            `[permix] Both ${relative(nuxt.options.rootDir, existing)} and ${relative(nuxt.options.rootDir, join(dir, file))} define the "${name}" instance. Keep one.`
          )
        }
        found.set(name, join(dir, file))
      }
    }

    return found
  }

  const instances = new Map<string, string>()
  for (const sharedDir of sharedDirs) {
    for (const [name, file] of scanLayer(sharedDir)) {
      if (!instances.has(name)) {
        instances.set(name, file)
      }
    }
  }

  if (instances.size === 0) {
    console.warn(
      '[permix] No instances found. Create `shared/permix.ts` exporting `definePermix(...)`.'
    )
  }

  const serverContextFile = serverDirs
    .map((dir) => findFile(join(dir, 'permix')))
    .find(Boolean)

  if (instances.size > 0 && !serverContextFile) {
    console.warn(
      '[permix] No `server/permix.ts` found, so every `shared/permix` rule runs with an `undefined` context. Create it with `export default definePermixContext((event) => ({ ... }))`.'
    )
  }

  // `#permix/config`: build-time options for the app. Not runtime config: the
  // Nitro route is fixed at build time, so a runtime override
  // (`NUXT_PUBLIC_…`) would point the browser at a route that doesn't exist.
  const configFile = join(nuxt.options.buildDir, 'permix/config.mjs')
  nuxt.options.build.templates.push({
    filename: 'permix/config.mjs',
    dst: configFile,
    write: true,
    getContents: () => `export const endpoint = ${JSON.stringify(endpoint)}`,
  })
  nuxt.options.alias['#permix/config'] = configFile

  // Adding or removing an instance or the context file changes generated
  // code and types: restart in dev.
  const watchedFiles = new Set(
    [...sharedDirs, ...serverDirs].map((dir) => join(dir, 'permix'))
  )
  const watchedDirs = sharedDirs.map((dir) => join(dir, 'permix') + path.sep)
  nuxt.hook('builder:watch', async (event: string, file: string) => {
    if (event !== 'add' && event !== 'unlink') {
      return
    }
    // Nuxt 3 emits paths relative to `srcDir`, Nuxt 4 absolute ones.
    const absolute = resolve(nuxt.options.srcDir ?? nuxt.options.rootDir, file)
    if (
      watchedFiles.has(absolute.replace(/\.[cm]?[jt]s$/, '')) ||
      watchedDirs.some((dir) => absolute.startsWith(dir))
    ) {
      await nuxt.callHook?.('restart')
    }
  })

  // `#permix/instances`: the shared rules, imported by both the app and Nitro.
  const instancesFile = join(nuxt.options.buildDir, 'permix/instances.mjs')
  nuxt.options.build.templates.push({
    filename: 'permix/instances.mjs',
    dst: instancesFile,
    write: true,
    getContents: () => {
      const entries = [...instances.entries()]
      return [
        ...entries.map(
          ([, file], i) => `import i${i} from ${JSON.stringify(file)}`
        ),
        `export const instances = {`,
        ...entries.map(([name], i) => `  ${JSON.stringify(name)}: i${i},`),
        `}`,
        // A clear error instead of `reading 'rules'` deep in the runtime.
        ...entries.map(
          ([name, file], i) =>
            `if (typeof i${i}?.rules !== 'function') throw new Error(${JSON.stringify(
              `[permix] ${relative(nuxt.options.rootDir, file)} must \`export default definePermix(...)\` (the "${name}" instance). Prefix helper files in shared/permix/ with \`_\`.`
            )})`
        ),
      ].join('\n')
    },
  })
  nuxt.options.alias['#permix/instances'] = instancesFile

  // Types: register instances and type `definePageMeta({ permix })`.
  const typesFile = join(nuxt.options.buildDir, 'types/permix.d.ts')
  const typesDir = dirname(typesFile)
  const importPath = (file: string) => {
    const relativePath = relative(typesDir, file).replace(/\.[cm]?[jt]s$/, '')
    return JSON.stringify(
      relativePath.startsWith('.') ? relativePath : `./${relativePath}`
    )
  }
  nuxt.options.build.templates.push({
    filename: 'types/permix.d.ts',
    dst: typesFile,
    write: true,
    getContents: () =>
      [
        `declare module 'permix/nuxt' {`,
        `  interface PermixRegister {`,
        `    instances: {`,
        ...[...instances.entries()].map(
          ([name, file]) =>
            `      ${JSON.stringify(name)}: typeof import(${importPath(file)}).default`
        ),
        `    }`,
        `  }`,
        `}`,
        `declare module '#app' {`,
        `  interface PageMeta {`,
        `    permix?: import('permix/nuxt').PermixPageRule`,
        `  }`,
        `}`,
        `export {}`,
      ].join('\n'),
  })

  // Server only: `h3` resolves in Nitro's tsconfig, not in the app's.
  const nitroTypesFile = join(nuxt.options.buildDir, 'types/permix-nitro.d.ts')
  nuxt.options.build.templates.push({
    filename: 'types/permix-nitro.d.ts',
    dst: nitroTypesFile,
    write: true,
    getContents: () =>
      [
        `declare module 'permix/nuxt' {`,
        `  interface PermixRegister {`,
        `    event: import('h3').H3Event`,
        `  }`,
        `}`,
        `export {}`,
      ].join('\n'),
  })

  // `nuxt.config.ts`: type the `permix` key (`@nuxt/schema` resolves there).
  const configTypesFile = join(
    nuxt.options.buildDir,
    'types/permix-config.d.ts'
  )
  nuxt.options.build.templates.push({
    filename: 'types/permix-config.d.ts',
    dst: configTypesFile,
    write: true,
    getContents: () =>
      [
        `declare module '@nuxt/schema' {`,
        `  interface NuxtConfig {`,
        `    permix?: import('permix/nuxt').ModuleOptions`,
        `  }`,
        `  interface NuxtOptions {`,
        `    permix?: import('permix/nuxt').ModuleOptions`,
        `  }`,
        `}`,
        `export {}`,
      ].join('\n'),
  })

  nuxt.hook('prepare:types', (payload: any) => {
    payload.references ||= []
    payload.references.push({ path: typesFile })
    payload.sharedReferences ||= []
    payload.sharedReferences.push({ path: typesFile })
    payload.nodeReferences ||= []
    payload.nodeReferences.push({ path: configTypesFile })
  })
  nuxt.hook('nitro:prepare:types', (payload: any) => {
    payload.references ||= []
    payload.references.push({ path: typesFile }, { path: nitroTypesFile })
  })

  // App
  nuxt.options.build.transpile.push(runtimeDir)
  nuxt.options.plugins.unshift({ src: runtime('app/plugin.mjs'), mode: 'all' })

  nuxt.hook('imports:extend', (imports: any[]) => {
    const from = runtime('app/composables.mjs')
    imports.push({ name: 'usePermix', from }, { name: 'refreshPermix', from })
  })

  nuxt.hook('components:extend', (components: any[]) => {
    const filePath = runtime('app/components.mjs')
    components.push({
      pascalName: 'PermixCheck',
      kebabName: 'permix-check',
      export: 'PermixCheck',
      filePath,
      shortPath: filePath,
      chunkName: 'components/permix-check',
      global: false,
      prefetch: false,
      preload: false,
      mode: 'all',
      priority: 0,
      meta: {},
    })
  })

  nuxt.hook('app:resolve', (app: any) => {
    app.middleware.push({
      name: 'permix',
      path: runtime('app/middleware.mjs'),
      global: true,
    })
  })

  // Server
  nuxt.hook('nitro:config', (config: any) => {
    config.virtual ||= {}
    config.virtual['#permix/server'] = serverContextFile
      ? `export { default } from ${JSON.stringify(serverContextFile)}`
      : `export default undefined`

    config.externals ||= {}
    config.externals.inline ||= []
    config.externals.inline.push(runtimeDir)

    config.plugins ||= []
    config.plugins.push(runtime('server/plugin.mjs'))

    config.handlers ||= []
    config.handlers.push({
      route: endpoint,
      method: 'get',
      handler: runtime('server/handler.mjs'),
    })

    // The endpoint answers per user: never let a catch-all `isr` / `swr` /
    // `cache` / `prerender` rule share it through Nitro or a CDN.
    config.routeRules ||= {}
    const existing = config.routeRules[endpoint] ?? {}
    config.routeRules[endpoint] = {
      ...existing,
      cache: false,
      swr: false,
      isr: false,
      prerender: false,
      headers: { ...existing.headers, 'cache-control': 'private, no-store' },
    }

    // Respect `imports: false`. Without auto-imports, import the utilities
    // from `permix/nuxt/server`.
    if (config.imports !== false) {
      const from = runtime('server/utils.mjs')
      config.imports ||= {}
      config.imports.imports ||= []
      config.imports.imports.push(
        ...SERVER_UTILS.map((name) => ({ name, from }))
      )
    }
  })
}

permixModule.getMeta = () =>
  Promise.resolve({
    name: 'permix',
    configKey: 'permix',
    compatibility: { nuxt: '>=3.16.0' },
  })
