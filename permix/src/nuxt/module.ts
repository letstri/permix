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

/** The subset of the Nuxt instance the module touches. Kept structural so the
 * package needs no `@nuxt/kit` / `@nuxt/schema` dependency. */
interface NuxtLike {
  options: {
    rootDir: string
    buildDir: string
    serverDir: string
    dir?: { shared?: string }
    alias: Record<string, string>
    plugins: (string | { src: string; mode?: string })[]
    build: { transpile: (string | RegExp)[]; templates: any[] }
    runtimeConfig: { public: Record<string, any> }
    permix?: ModuleOptions
  }
  hook: (name: string, fn: (...args: any[]) => any) => void
}

const EXTENSIONS = ['.ts', '.mts', '.js', '.mjs']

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
  const options: Required<ModuleOptions> = {
    endpoint: '/_permix',
    ...nuxt.options.permix,
    ...inlineOptions,
  }

  const runtimeDir = fileURLToPath(new URL('runtime', import.meta.url))
  const runtime = (path: string) => join(runtimeDir, path)

  const findFile = (base: string) =>
    EXTENSIONS.map((ext) => base + ext).find((file) => existsSync(file))

  function scanInstances() {
    const sharedDir = resolve(
      nuxt.options.rootDir,
      nuxt.options.dir?.shared ?? 'shared'
    )
    const instances = new Map<string, string>()

    const single = findFile(join(sharedDir, 'permix'))
    if (single) {
      instances.set('default', single)
    }

    const dir = join(sharedDir, 'permix')
    if (existsSync(dir)) {
      for (const file of readdirSync(dir)) {
        if (!EXTENSIONS.includes(extname(file)) || file.endsWith('.d.ts')) {
          continue
        }
        const name = basename(file, extname(file))
        instances.set(name === 'index' ? 'default' : name, join(dir, file))
      }
    }

    return instances
  }

  const instances = scanInstances()

  if (instances.size === 0) {
    console.warn(
      '[permix] No instances found. Create `shared/permix.ts` exporting `definePermix(...)`.'
    )
  }

  const serverContextFile = findFile(join(nuxt.options.serverDir, 'permix'))

  nuxt.options.runtimeConfig.public.permix = { endpoint: options.endpoint }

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
      ].join('\n')
    },
  })
  nuxt.options.alias['#permix/instances'] = instancesFile

  // Types: register instances and type `definePageMeta({ permix })`.
  const typesFile = join(nuxt.options.buildDir, 'types/permix.d.ts')
  const typesDir = dirname(typesFile)
  const importPath = (file: string) => {
    const path = relative(typesDir, file).replace(/\.[cm]?[jt]s$/, '')
    return JSON.stringify(path.startsWith('.') ? path : `./${path}`)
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
  nuxt.hook('prepare:types', (payload: any) => {
    payload.references ||= []
    payload.references.push({ path: typesFile })
    payload.sharedReferences ||= []
    payload.sharedReferences.push({ path: typesFile })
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
      route: options.endpoint,
      method: 'get',
      handler: runtime('server/handler.mjs'),
    })

    const from = runtime('server/utils.mjs')
    config.imports ||= {}
    config.imports.imports ||= []
    config.imports.imports.push(
      ...[
        'definePermixContext',
        'getPermix',
        'getPermixContext',
        'requirePermission',
      ].map((name) => ({ name, from }))
    )
  })
}

permixModule.getMeta = () =>
  Promise.resolve({
    name: 'permix',
    configKey: 'permix',
    compatibility: { nuxt: '>=3.16.0' },
  })
