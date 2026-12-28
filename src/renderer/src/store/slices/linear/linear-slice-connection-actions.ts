import type { LinearSlice } from './linear-slice-contract'
import {
  linearConnect,
  linearSelectWorkspace,
  linearTestConnection
} from '@/runtime/linear/runtime-linear-client'
import {
  linearChooseConnectionForTarget,
  linearDisconnectForTarget
} from '@/runtime/linear/runtime-linear-account-client'
import type { LinearConnectResult } from '#shared/rpc-contract/linear/linear-rpc-results'
import {
  beginLinearMutation,
  isCurrentLinearMutation,
  isCurrentLinearStatusRead,
  getLinearStatusReadGeneration
} from './linear-slice-request-state'
import { looksLikeAuthError } from './linear-cache'
import { isIntegrationCredentialDecryptionError } from '../../../../../shared/secure-storage/integration-credential-errors'
import { detachLinearIssuePublication } from './linear-issue-write-publication'
import { isCurrentLinearRuntimeContext, type LinearReadScope } from './linear-slice-scope'
import {
  acknowledgeLinearAccount,
  publishLinearAccountStatus,
  removeLinearAccountWorkspaces,
  readLinearAccountStatus
} from './linear-slice-status-actions'
import type { AppStoreGet, AppStoreSet } from '../../types'

type LinearConnectionAction =
  | 'testLinearConnection'
  | 'connectLinear'
  | 'chooseLinearConnection'
  | 'selectLinearWorkspace'
  | 'disconnectLinear'
  | 'disconnectLinearWorkspace'

/** Each body takes the scope read when the user acted: the default host can change while this chunk loads. */
type LinearConnectionBodies = {
  [K in LinearConnectionAction]: (
    scope: LinearReadScope,
    ...args: Parameters<LinearSlice[K]>
  ) => ReturnType<LinearSlice[K]>
}

let changesUnderWay = 0

export function createLinearConnectionActions(
  set: AppStoreSet,
  get: AppStoreGet
): LinearConnectionBodies {
  /** Overlapping changes can answer in another order than the host made them, so then it is asked again. */
  const change = async <T>(
    scope: LinearReadScope,
    send: () => Promise<T>,
    show: (result: T) => void
  ): Promise<T> => {
    const overlaps = changesUnderWay > 0
    changesUnderWay += 1
    const mutation = beginLinearMutation()
    const generation = getLinearStatusReadGeneration()
    const inContext = () => isCurrentLinearRuntimeContext(scope.runtimeContextKey, get().settings)
    let superseded = true
    try {
      const result = await send()
      superseded =
        overlaps || !isCurrentLinearMutation(mutation) || !isCurrentLinearStatusRead(generation)
      if (!superseded && inContext()) {
        show(result)
      }
      return result
    } finally {
      changesUnderWay -= 1
      if (superseded && inContext()) {
        void readLinearAccountStatus(set, get, scope)
      }
    }
  }
  const showAccess = (scope: LinearReadScope) => (result: LinearConnectResult) => {
    if (result.ok) {
      acknowledgeLinearAccount(set, get, scope, result.viewer, result.workspace)
    } else if (
      looksLikeAuthError(result.error) ||
      isIntegrationCredentialDecryptionError(result.error)
    ) {
      void readLinearAccountStatus(set, get, scope)
    }
  }
  return {
    testLinearConnection: async (scope, workspaceId) => {
      try {
        return await change(
          scope,
          () => linearTestConnection(scope.settings, workspaceId),
          showAccess(scope)
        )
      } catch (error) {
        return { ok: false as const, error: error instanceof Error ? error.message : 'Test failed' }
      }
    },
    connectLinear: async (scope, access) => {
      try {
        return await change(scope, () => linearConnect(scope.settings, access), showAccess(scope))
      } catch (error) {
        return {
          ok: false as const,
          error: error instanceof Error ? error.message : 'Connection failed'
        }
      }
    },
    chooseLinearConnection: (scope, choice) =>
      change(
        scope,
        async () => {
          const status = await linearChooseConnectionForTarget(scope.target, choice)
          detachLinearIssuePublication(scope, true)
          return status
        },
        (status) => publishLinearAccountStatus(set, get, scope, status)
      ),
    selectLinearWorkspace: async (scope, workspaceId) => {
      await change(
        scope,
        () => linearSelectWorkspace(scope.settings, workspaceId),
        (status) => publishLinearAccountStatus(set, get, scope, status)
      )
    },
    disconnectLinear: async (scope) => {
      detachLinearIssuePublication(scope, true)
      await change(
        scope,
        () => linearDisconnectForTarget(scope.target),
        () =>
          publishLinearAccountStatus(set, get, scope, {
            connected: false,
            viewer: null,
            connectionChoice: get().linearStatus.connectionChoice
          })
      )
    },
    disconnectLinearWorkspace: async (scope, access) => {
      await change(
        scope,
        () => linearDisconnectForTarget(scope.target, access),
        () => {
          removeLinearAccountWorkspaces(set, get, scope, [access.workspaceId])
          // Another window may have changed the connection since this one was shown.
          void readLinearAccountStatus(set, get, scope)
        }
      )
    }
  }
}
