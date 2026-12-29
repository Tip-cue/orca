import { getStatus } from '../../../../../linear/accounts/linear-account-client'
import {
  asLinearAgent,
  isLinearAgentCall,
  savedLinearConnectionChoice
} from '../../../../../linear/accounts/linear-connection-choice'
import { InvalidArgumentError, type RpcContext, type RpcMethodDeclaration } from '../../../core'
import { isPersonRpcCaller } from '../../../callers/rpc-caller-identity'

type Caller = Pick<RpcContext, 'caller' | 'plugin' | 'orchestrationCaller'>

const isPerson = (context: Caller): boolean =>
  isPersonRpcCaller(context) && context.orchestrationCaller === undefined

/** Picking Claude is for the app: agents, the CLI and plugins keep the saved key or sign-in. */
export function withLinearCaller<T extends RpcMethodDeclaration>(methods: readonly T[]): T[] {
  return methods.map((method) => ({
    ...method,
    handler: (params: never, context: RpcContext) =>
      isPerson(context)
        ? method.handler(params, context)
        : asLinearAgent(() => method.handler(params, context))
  }))
}

/** Claude's Linear connection acts as the user, so only a window or phone they use may write with it. */
export async function assertClaudeLinearWriter(context: Caller): Promise<void> {
  if (isPerson(context) || (await savedLinearConnectionChoice()) !== 'claude') {
    return
  }
  const usesKey = isLinearAgentCall() && (await getStatus()).connected
  if (!usesKey) {
    throw new InvalidArgumentError(
      'Linear is connected through Claude Code, where only the user can make changes, in the app. Connect a Linear API key to let agents write.'
    )
  }
}
