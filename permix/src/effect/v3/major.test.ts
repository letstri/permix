import { describe, expect, it, vi } from 'vitest'

import { PermixError } from '../../core'
import { createPermix } from './permix'

// Simulate an app that installed Effect 4 but imports `permix/effect/v3`.
vi.mock('effect-v3', () => vi.importActual('effect'))

describe('permix/effect/v3 on Effect 4', () => {
  it('should point to permix/effect instead of crashing obscurely', () => {
    expect(() => createPermix()).toThrow(PermixError)
    expect(() => createPermix()).toThrow('import from "permix/effect"')
  })
})
