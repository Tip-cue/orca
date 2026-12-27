import { defineFixture } from '../../../component-fixtures/component-fixture'
import type { LinearConnectionStatus } from '#shared/linear/workspace-types'
import type { LinearCardConnection } from './integration-card-connection'
import { LinearIntegrationCard } from './linear-integration-card'

const workspace = {
  id: 'org-1',
  organizationId: 'org-1',
  organizationName: 'Example',
  displayName: 'Sam',
  email: 'sam@example.com'
}
const throughKey: LinearConnectionStatus = {
  connected: true,
  viewer: null,
  workspaces: [workspace],
  connectionChoice: 'apiKey'
}
const throughClaude: LinearConnectionStatus = {
  ...throughKey,
  workspaces: [{ ...workspace, viaClaude: true }],
  connectionChoice: 'claude'
}
const nothing: LinearConnectionStatus = { connected: false, viewer: null }

function card(status: LinearConnectionStatus, error?: string) {
  const answer = async () => (error ? { ok: false, error } : { ok: true })
  const connection: LinearCardConnection = {
    hostKey: 'fixture',
    hostLabel: 'Studio server',
    status,
    checking: false,
    connected: status.connected,
    unreachableNote: null,
    writeBlockedNote: null,
    recheck: () => undefined,
    test: answer,
    connectViaClaude: answer,
    disconnect: async () => undefined,
    statusKnown: true,
    choose: async () => undefined
  }
  return defineFixture({
    width: 640,
    render: () => (
      <LinearIntegrationCard
        hostScope={{ target: { kind: 'environment', environmentId: 'studio' }, available: true }}
        pickedConnection={connection}
      />
    )
  })
}

export const claude = card(throughClaude)
export const claudeNeedsSignIn = card(
  throughClaude,
  'Claude Code is not signed in to Linear. Run /mcp in Claude Code to sign in, then try again.'
)
export const claudeMissing = card(
  { ...nothing, connectionChoice: 'claude' },
  'Claude Code is not installed on this host.'
)
export const apiKey = card(throughKey)
export const neverPicked = card({ ...nothing, connectionChoice: null })
export const olderHost = card(nothing)
