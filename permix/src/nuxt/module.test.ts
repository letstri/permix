/** @vitest-environment node */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import permixModule, {
  isInstanceFile,
  isSupportedNuxt,
  normalizeEndpoint,
} from './module'

const { join } = path

function createNuxt(
  rootDir: string,
  permix?: Record<string, unknown>,
  extra: Record<string, unknown> = {}
) {
  const hooks = new Map<string, ((...args: any[]) => any)[]>()
  const called: string[] = []

  const nuxt = {
    options: {
      rootDir,
      buildDir: join(rootDir, '.nuxt'),
      serverDir: join(rootDir, 'server'),
      dir: { shared: 'shared' },
      alias: {} as Record<string, string>,
      plugins: [] as any[],
      build: { transpile: [] as any[], templates: [] as any[] },
      permix,
      ...extra,
    },
    hook(name: string, fn: (...args: any[]) => any) {
      hooks.set(name, [...(hooks.get(name) ?? []), fn])
    },
    callHook(name: string) {
      called.push(name)
    },
  }

  async function callHook(name: string, ...args: any[]) {
    await Promise.all((hooks.get(name) ?? []).map((fn) => fn(...args)))
  }

  function template(filename: string): string {
    const found = nuxt.options.build.templates.find(
      (t) => t.filename === filename
    )
    if (!found) {
      throw new Error(`Template ${filename} not registered`)
    }
    return found.getContents()
  }

  return { nuxt, callHook, template, called }
}

function write(path: string, content = 'export default {}') {
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, content)
}

describe('permix/nuxt module', () => {
  let rootDir: string

  beforeEach(() => {
    rootDir = mkdtempSync(join(tmpdir(), 'permix-nuxt-'))
  })

  afterEach(() => {
    rmSync(rootDir, { recursive: true, force: true })
  })

  it('registers shared/permix.ts as the default instance', () => {
    write(join(rootDir, 'shared/permix.ts'))
    const { nuxt, template } = createNuxt(rootDir)

    permixModule({}, nuxt)

    const instances = template('permix/instances.mjs')
    expect(instances).toContain(join(rootDir, 'shared/permix.ts'))
    expect(instances).toContain('"default": i0')
    expect(nuxt.options.alias['#permix/instances']).toBe(
      join(rootDir, '.nuxt/permix/instances.mjs')
    )
  })

  it('names instances in shared/permix/ after their file, index as default', () => {
    write(join(rootDir, 'shared/permix/index.ts'))
    write(join(rootDir, 'shared/permix/flags.ts'))
    write(join(rootDir, 'shared/permix/types.d.ts'), 'export {}')
    write(join(rootDir, 'shared/permix/readme.md'), '')
    const { nuxt, template } = createNuxt(rootDir)

    permixModule({}, nuxt)

    const instances = template('permix/instances.mjs')
    expect(instances).toContain('"default"')
    expect(instances).toContain('"flags"')
    expect(instances).not.toContain('types')
    expect(instances).not.toContain('readme')

    const types = template('types/permix.d.ts')
    expect(types).toContain(
      `"default": typeof import("../../shared/permix/index").default`
    )
    expect(types).toContain(
      `"flags": typeof import("../../shared/permix/flags").default`
    )
    expect(types).toContain(`permix?: import('permix/nuxt').PermixPageRule`)
  })

  it('warns when no instance is found', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { nuxt } = createNuxt(rootDir)

    permixModule({}, nuxt)

    expect(warn).toHaveBeenCalledWith(expect.stringContaining('No instances'))
    warn.mockRestore()
  })

  it('wires the app runtime', async () => {
    write(join(rootDir, 'shared/permix.ts'))
    const { nuxt, callHook } = createNuxt(rootDir)

    permixModule({}, nuxt)

    expect(nuxt.options.plugins[0].src).toMatch(/runtime\/app\/plugin\.mjs$/)
    expect(nuxt.options.build.transpile[0]).toMatch(/runtime$/)

    const imports: any[] = []
    await callHook('imports:extend', imports)
    expect(imports.map((i) => i.name)).toStrictEqual([
      'usePermix',
      'refreshPermix',
    ])

    const components: any[] = []
    await callHook('components:extend', components)
    expect(components[0]).toMatchObject({
      pascalName: 'PermixCheck',
      export: 'PermixCheck',
    })

    const app = { middleware: [] as any[] }
    await callHook('app:resolve', app)
    expect(app.middleware[0]).toMatchObject({ name: 'permix', global: true })

    const payload: any = {}
    await callHook('prepare:types', payload)
    expect(payload.references[0].path).toMatch(/types\/permix\.d\.ts$/)
  })

  it('wires Nitro with the server context file and the endpoint', async () => {
    write(join(rootDir, 'shared/permix.ts'))
    write(join(rootDir, 'server/permix.ts'))
    const { nuxt, callHook, template } = createNuxt(rootDir)

    permixModule({}, nuxt)

    const config: any = {}
    await callHook('nitro:config', config)

    expect(config.virtual['#permix/server']).toBe(
      `export { default } from ${JSON.stringify(join(rootDir, 'server/permix.ts'))}`
    )
    expect(config.handlers[0]).toMatchObject({
      route: '/_permix',
      method: 'get',
    })
    expect(config.plugins[0]).toMatch(/runtime\/server\/plugin\.mjs$/)
    expect(config.imports.imports.map((i: any) => i.name)).toStrictEqual([
      'definePermixContext',
      'getPermix',
      'getPermixContext',
      'requirePermission',
    ])
    expect(template('permix/config.mjs')).toBe(
      'export const endpoint = "/_permix"'
    )
    expect(nuxt.options.alias['#permix/config']).toBe(
      join(rootDir, '.nuxt/permix/config.mjs')
    )

    const types: any = {}
    await callHook('nitro:prepare:types', types)
    expect(types.references).toHaveLength(2)
    expect(template('types/permix-nitro.d.ts')).toContain(
      `event: import('h3').H3Event`
    )
  })

  it('exports an undefined context resolver without server/permix.ts', async () => {
    write(join(rootDir, 'shared/permix.ts'))
    const { nuxt, callHook } = createNuxt(rootDir)

    permixModule({}, nuxt)

    const config: any = {}
    await callHook('nitro:config', config)
    expect(config.virtual['#permix/server']).toBe('export default undefined')
  })

  it('reads the endpoint from inline options and nuxt.config', async () => {
    write(join(rootDir, 'shared/permix.ts'))

    const fromConfig = createNuxt(rootDir, { endpoint: '/api/permix' })
    permixModule({}, fromConfig.nuxt)
    const config: any = {}
    await fromConfig.callHook('nitro:config', config)
    expect(config.handlers[0].route).toBe('/api/permix')

    const inline = createNuxt(rootDir, { endpoint: '/api/permix' })
    permixModule({ endpoint: '/x' }, inline.nuxt)
    expect(inline.template('permix/config.mjs')).toBe(
      'export const endpoint = "/x"'
    )
  })

  it('keeps the endpoint out of every cache, even under catch-all rules', async () => {
    write(join(rootDir, 'shared/permix.ts'))
    const { nuxt, callHook } = createNuxt(rootDir)

    permixModule({}, nuxt)

    const config: any = {
      routeRules: {
        '/**': { isr: 60 },
        '/_permix': { headers: { 'x-custom': '1' } },
      },
    }
    await callHook('nitro:config', config)

    expect(config.routeRules['/_permix']).toStrictEqual({
      cache: false,
      swr: false,
      isr: false,
      prerender: false,
      headers: { 'x-custom': '1', 'cache-control': 'private, no-store' },
    })
    expect(config.routeRules['/**']).toStrictEqual({ isr: 60 })
  })

  it('respects disabled Nitro imports', async () => {
    write(join(rootDir, 'shared/permix.ts'))
    const { nuxt, callHook } = createNuxt(rootDir)

    permixModule({}, nuxt)

    const config: any = { imports: false }
    await callHook('nitro:config', config)
    expect(config.imports).toBe(false)
  })

  it('normalizes the endpoint', () => {
    expect(normalizeEndpoint('api/_permix')).toBe('/api/_permix')
    expect(normalizeEndpoint('/api/_permix/')).toBe('/api/_permix')
    expect(normalizeEndpoint('//x')).toBe('/x')
  })

  it('throws when two files define the same instance', () => {
    write(join(rootDir, 'shared/permix.ts'))
    write(join(rootDir, 'shared/permix/index.ts'))
    const { nuxt } = createNuxt(rootDir)

    expect(() => {
      permixModule({}, nuxt)
    }).toThrow('define the "default" instance')
  })

  it('collects instances and the context file from layers, project first', () => {
    const layerDir = join(rootDir, 'layer')
    write(join(rootDir, 'shared/permix.ts'))
    write(join(layerDir, 'shared/permix/index.ts'))
    write(join(layerDir, 'shared/permix/flags.ts'))
    write(join(layerDir, 'server/permix.ts'))
    const { nuxt, template, callHook } = createNuxt(rootDir, undefined, {
      _layers: [{ config: { rootDir } }, { config: { rootDir: layerDir } }],
    })

    permixModule({}, nuxt)

    const instances = template('permix/instances.mjs')
    expect(instances).toContain(join(rootDir, 'shared/permix.ts'))
    expect(instances).not.toContain(join(layerDir, 'shared/permix/index.ts'))
    expect(instances).toContain(join(layerDir, 'shared/permix/flags.ts'))

    const config: any = {}
    void callHook('nitro:config', config)
    expect(config.virtual['#permix/server']).toContain(
      join(layerDir, 'server/permix.ts')
    )
  })

  it('restarts Nuxt when an instance or the context file is added or removed', async () => {
    write(join(rootDir, 'shared/permix.ts'))
    const { nuxt, callHook, called } = createNuxt(rootDir)

    permixModule({}, nuxt)

    await callHook('builder:watch', 'change', 'shared/permix.ts')
    await callHook('builder:watch', 'add', 'shared/users.ts')
    expect(called).toStrictEqual([])

    await callHook('builder:watch', 'add', 'shared/permix/flags.ts')
    await callHook('builder:watch', 'unlink', 'server/permix.ts')
    expect(called).toStrictEqual(['restart', 'restart'])
  })

  it('resolves Nuxt 3 watch paths against srcDir', async () => {
    write(join(rootDir, 'shared/permix.ts'))
    const { nuxt, callHook, called } = createNuxt(rootDir, undefined, {
      srcDir: join(rootDir, 'app'),
    })
    permixModule({}, nuxt)

    await callHook('builder:watch', 'add', '../shared/permix/flags.ts')

    expect(called).toStrictEqual(['restart'])
  })

  it('skips test, spec, declaration and `_` helper files in shared/permix/', () => {
    write(join(rootDir, 'shared/permix/flags.ts'))
    write(join(rootDir, 'shared/permix/flags.test.ts'))
    write(join(rootDir, 'shared/permix/flags.spec.mts'))
    write(join(rootDir, 'shared/permix/_utils.ts'))
    const { nuxt, template } = createNuxt(rootDir)

    permixModule({}, nuxt)

    const instances = template('permix/instances.mjs')
    expect(instances).toContain('"flags": i0')
    expect(instances).not.toContain('test')
    expect(instances).not.toContain('spec')
    expect(instances).not.toContain('_utils')
    expect(isInstanceFile('roles.ts')).toBe(true)
    expect(isInstanceFile('roles.d.mts')).toBe(false)
  })

  it('validates the default export of every instance file at runtime', () => {
    write(join(rootDir, 'shared/permix/flags.ts'))
    const { nuxt, template } = createNuxt(rootDir)

    permixModule({}, nuxt)

    expect(template('permix/instances.mjs')).toContain(
      `if (typeof i0?.rules !== 'function') throw new Error(`
    )
  })

  it('warns when instances exist but server/permix.ts does not', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    write(join(rootDir, 'shared/permix.ts'))
    const { nuxt } = createNuxt(rootDir)

    permixModule({}, nuxt)

    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('No `server/permix.ts` found')
    )
    warn.mockRestore()
  })

  it('rejects Nuxt versions below 3.16', () => {
    write(join(rootDir, 'shared/permix.ts'))
    const { nuxt } = createNuxt(rootDir)

    expect(() => {
      permixModule({}, { ...nuxt, _version: '3.12.4' })
    }).toThrow('requires Nuxt >=3.16.0, found 3.12.4')
    expect(isSupportedNuxt('3.16.0')).toBe(true)
    expect(isSupportedNuxt('3.16.0-29123.abc')).toBe(true)
    expect(isSupportedNuxt('4.0.0-alpha.1')).toBe(true)
    expect(isSupportedNuxt('v3.15.4')).toBe(false)
  })

  it('types the `permix` key of nuxt.config', async () => {
    write(join(rootDir, 'shared/permix.ts'))
    const { nuxt, callHook, template } = createNuxt(rootDir)

    permixModule({}, nuxt)

    const payload: any = {}
    await callHook('prepare:types', payload)
    expect(payload.nodeReferences[0].path).toMatch(/permix-config\.d\.ts$/)
    expect(template('types/permix-config.d.ts')).toContain(
      `permix?: import('permix/nuxt').ModuleOptions`
    )
  })

  it('exposes module meta', async () => {
    await expect(permixModule.getMeta()).resolves.toMatchObject({
      name: 'permix',
      configKey: 'permix',
    })
  })
})
