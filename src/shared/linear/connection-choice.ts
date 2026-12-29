import type { LinearConnectionStatus } from './workspace-types'

export const LINEAR_CONNECTION_CHOICES = ['claude', 'apiKey'] as const

/** How a host reaches Linear for Tasks. `apiKey` also covers Orca's own Linear sign-in. */
export type LinearConnectionChoice = (typeof LINEAR_CONNECTION_CHOICES)[number]

export function isLinearConnectionChoice(value: unknown): value is LinearConnectionChoice {
  return LINEAR_CONNECTION_CHOICES.some((choice) => choice === value)
}

export function linearConnectionOf(item: { viaClaude?: true }): LinearConnectionChoice {
  return item.viaClaude ? 'claude' : 'apiKey'
}

/** The connection a status describes; null when nothing is connected and none was picked. */
export function linearStatusConnection(
  status: Pick<LinearConnectionStatus, 'connected' | 'connectionChoice' | 'workspaces'>
): LinearConnectionChoice | null {
  // An older host can use Claude's workspace although nobody picked it.
  return (
    status.connectionChoice ??
    (status.connected ? linearConnectionOf(status.workspaces?.[0] ?? {}) : null)
  )
}
