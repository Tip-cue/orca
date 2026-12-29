import { AsyncLocalStorage } from 'node:async_hooks'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  isLinearConnectionChoice,
  type LinearConnectionChoice
} from '#shared/linear/connection-choice'
import type { LinearWorkspaceSelection } from '#shared/linear/workspace-types'
import { taskProviderFailure } from '#shared/work-items/task-provider-failure'
import { replaceCredentialMetadataFile } from '../../credentials/credential-file-io'
import { ensureOrcaUserDir, orcaUserDir } from '../../credentials/orca-user-directory'
import { getClients, type LinearClientForWorkspace } from './linear-account-client'

const choicePath = (): string => join(orcaUserDir(), 'linear-connection.json')

/** What the user picked in Settings; null when they never picked, which works as `apiKey`. */
export async function savedLinearConnectionChoice(): Promise<LinearConnectionChoice | null> {
  let text: string
  try {
    text = await readFile(choicePath(), 'utf-8')
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return null
    }
    // Falling back to "never picked" could use the account the user switched away from.
    throw error
  }
  const { choice }: { choice?: unknown } = JSON.parse(text)
  if (!isLinearConnectionChoice(choice)) {
    throw new Error('The saved Linear connection choice is not valid')
  }
  return choice
}

export async function saveLinearConnectionChoice(choice: LinearConnectionChoice): Promise<void> {
  await ensureOrcaUserDir()
  await replaceCredentialMetadataFile(choicePath(), JSON.stringify({ choice }))
}

const agentCall = new AsyncLocalStorage<true>()

/** Agents cannot write through Claude, so picking it for Tasks leaves them the key or sign-in. */
export function asLinearAgent<T>(run: () => T): T {
  return agentCall.run(true, run)
}

export const isLinearAgentCall = (): boolean => agentCall.getStore() === true

/** The choice for this caller: an agent never uses Claude's connection. */
export async function linearConnectionChoice(): Promise<LinearConnectionChoice | null> {
  const choice = await savedLinearConnectionChoice()
  return choice === 'claude' && isLinearAgentCall() ? null : choice
}

/** `getClients` for what Tasks shares with Claude: none when the user picked Claude over the key. */
export async function getChosenClients(
  workspaceId?: LinearWorkspaceSelection | null,
  signal?: AbortSignal
): Promise<LinearClientForWorkspace[]> {
  return (await linearConnectionChoice()) === 'claude' ? [] : getClients(workspaceId, signal)
}

/** Refuses a write the user began under the other connection, which can be another account. */
export function refuseChangedConnection(
  entry: LinearClientForWorkspace | undefined,
  begunUnder: LinearConnectionChoice | undefined
): { ok: false; error: string } | null {
  return begunUnder && begunUnder !== (entry ? 'apiKey' : 'claude')
    ? taskProviderFailure(
        'linear.connectionChanged',
        'The Linear connection changed after you opened this, so nothing was sent. Refresh Tasks, then try again.'
      )
    : null
}
