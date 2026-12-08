import { describe, expect, it, vi } from 'vitest'

import { PermixError } from '../core'
import { createPermix } from './permix'

// Simulate an app that installed Effect 3 but imports `permix/effect`.
vi.mock('effect', () => vi.importActual('effect-v3'))

describe('permix/effect on Effect 3', () => {
  it('should point to permix/effect/v3 instead of crashing obscurely', () => {
    expect(() => createPermix()).toThrow(PermixError)
    expect(() => createPermix()).toThrow('permix/effect/v3')
  })
})
