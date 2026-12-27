import type {
  LinearConnectionStatus,
  LinearWorkspaceSelection
} from '#shared/linear/workspace-types'
import { errorMessage } from '#shared/errors/error-message'
import * as account from '../accounts/linear-account-client'
import {
  claudeLinearWorkspace,
  clearClaudeLinearChoice,
  saveClaudeLinearChoice
} from './claude-linear-source'

// The connection the app shows: an API key or login, else the workspace the user reads through Claude.

export async function getStatus(): Promise<LinearConnectionStatus> {
  const [status, workspace] = await Promise.all([account.getStatus(), claudeLinearWorkspace()])
  return workspace
    ? {
        ...status,
        connected: true,
        viewer: workspace,
        workspaces: [workspace],
        activeWorkspaceId: workspace.id,
        selectedWorkspaceId: workspace.id
      }
    : status
}

export async function connectViaClaude(): ReturnType<typeof account.connect> {
  try {
    const { closeClaudeLinearSession, withClaudeLinear } = await import('./claude-linear-session')
    // A fresh process sees a server or sign-in the user has just added to Claude.
    closeClaudeLinearSession()
    const { workspace } = await withClaudeLinear(async (_call, viewer) => viewer)
    await saveClaudeLinearChoice(workspace)
    return { ok: true, viewer: workspace, workspace }
  } catch (error) {
    return { ok: false, error: errorMessage(error) }
  }
}

export async function disconnect(workspaceId?: string): Promise<void> {
  // Also after an API key: removing it must not bring back a Claude choice made before it.
  await clearClaudeLinearChoice()
  const { closeClaudeLinearSession } = await import('./claude-linear-session')
  closeClaudeLinearSession()
  await account.disconnect(workspaceId)
}

export async function selectWorkspace(
  workspaceId: LinearWorkspaceSelection
): Promise<LinearConnectionStatus> {
  await account.selectWorkspace(workspaceId)
  return getStatus()
}

export async function testConnection(
  workspaceId?: string
): ReturnType<typeof account.testConnection> {
  return (await claudeLinearWorkspace()) ? connectViaClaude() : account.testConnection(workspaceId)
}
