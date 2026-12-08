import { PermixError } from '../core/errors'

export class PermixInvalidActionsError extends PermixError {
  override readonly _tag = 'PermixInvalidActionsError' as const

  constructor() {
    super('`actions` must be a non-empty array of strings.')
    this.name = 'PermixInvalidActionsError'
  }
}
