import { setImmediate } from 'node:timers/promises'
import { expect, it, vi } from 'vitest'
import { createStore } from 'zustand'
import type { AppState } from './types'
import type { RowLessSource } from '@/runtime/hosts/selection/default-creation-host'
import { rowLessSourceTarget } from '@/runtime/hosts/selection/default-creation-host'
import { createJiraSlice } from './slices/jira/jira'
import { createLinearSlice } from './slices/linear/linear'

const sent = vi.hoisted((): Record<string, unknown> => ({}))
const host = vi.hoisted(() => ({
  connected: true,
  answerTest: (): void => {},
  answerDisconnect: (): void => {}
}))
const viewer = { displayName: 'sam', email: null, organizationName: 'Example' }
const workspace = { ...viewer, id: 'org-1', organizationId: 'org-1', viaClaude: true } as const

vi.mock('@/runtime/linear/runtime-linear-client', () => ({
  linearConnect: async (source: RowLessSource, apiKey: string) => {
    sent[apiKey] = rowLessSourceTarget(source)
    return { ok: false, error: 'refused' }
  },
  linearTestConnection: async () => {
    await new Promise<void>((resolve) => (host.answerTest = resolve))
    return { ok: true, viewer, workspace }
  },
  linearStatus: async () => ({
    connected: host.connected,
    viewer: null,
    workspaces: host.connected ? [workspace] : [],
    connectionChoice: 'claude'
  })
}))
vi.mock('@/runtime/linear/runtime-linear-account-client', () => ({
  linearDisconnectForTarget: async () => {
    host.connected = false
    await new Promise<void>((resolve) => (host.answerDisconnect = resolve))
  }
}))
vi.mock('@/runtime/jira/runtime-jira-client', () => ({
  jiraConnect: async (source: RowLessSource, args: { apiToken: string }) => {
    sent[args.apiToken] = rowLessSourceTarget(source)
    return { ok: false, error: 'refused' }
  }
}))

const settingsFor = (activeRuntimeEnvironmentId: string | null) =>
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: host routing reads only this setting.
  ({ activeRuntimeEnvironmentId }) as AppState['settings']
const newStore = () =>
  createStore<AppState>()(
    (...args) =>
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the tests call only these slices' connection actions.
      ({
        ...createJiraSlice(...args),
        ...createLinearSlice(...args),
        settings: settingsFor(null)
      }) as AppState
  )

it('sends a credential to the default host at submission, not the one at load time', async () => {
  const store = newStore()
  const connecting = [
    store.getState().connectLinear('linear-key'),
    store
      .getState()
      .connectJira({ siteUrl: 'https://x.test', email: 'a@x.test', apiToken: 'jira-token' })
  ]
  store.setState({ settings: settingsFor('other-server') })
  await Promise.all(connecting)

  expect(sent).toEqual({ 'linear-key': { kind: 'local' }, 'jira-token': { kind: 'local' } })
})

it('shows Linear as disconnected when a check overlaps the disconnect, in either order', async () => {
  for (const order of [
    ['answerTest', 'answerDisconnect'],
    ['answerDisconnect', 'answerTest']
  ] as const) {
    host.connected = true
    const store = newStore()
    await store.getState().checkLinearConnection(true)
    const answers = [host.answerTest, host.answerDisconnect]
    const changes = [
      store.getState().disconnectLinearWorkspace({ workspaceId: 'org-1', connection: 'claude' }),
      store.getState().testLinearConnection('org-1')
    ]
    await vi.waitFor(() => {
      expect(host.answerTest).not.toBe(answers[0])
      expect(host.answerDisconnect).not.toBe(answers[1])
    })
    for (const answer of order) {
      host[answer]()
    }
    await Promise.all(changes)
    await setImmediate()
    expect(store.getState().linearStatus.connected).toBe(false)
  }
})
