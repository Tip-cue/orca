import { claudeLinearWorkspace } from '../../../../../linear/claude-mcp/claude-linear-source'
import { InvalidArgumentError, type RpcContext } from '../../../core'
import { isPersonRpcCaller } from '../../../callers/rpc-caller-identity'

/** Claude's Linear connection acts as the user, so only a window or phone they use may write with it. */
export async function assertClaudeLinearWriter(
  context: Pick<RpcContext, 'caller' | 'plugin' | 'orchestrationCaller'>
): Promise<void> {
  if (isPersonRpcCaller(context) && context.orchestrationCaller === undefined) {
    return
  }
  if (await claudeLinearWorkspace()) {
    throw new InvalidArgumentError(
      'Linear is connected through Claude Code, where only the user can make changes, in the app. Connect a Linear API key to let agents write.'
    )
  }
}
