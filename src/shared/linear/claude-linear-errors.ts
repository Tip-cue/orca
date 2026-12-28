/** Failures of the Linear connection Orca borrows from Claude Code. IPC keeps only the message, so it doubles as the code. */
export const CLAUDE_LINEAR_ERRORS = {
  'linear.claudeMissing': 'Claude Code is not installed on this host.',
  'linear.claudeNoServer':
    'Claude Code has no usable Linear MCP server. Add Linear to Claude Code, then try again.',
  'linear.claudeSignIn':
    'Claude Code is not signed in to Linear. Run /mcp in Claude Code to sign in, then try again.',
  'linear.claudeRefused': 'Claude Code’s permission rules refused this Linear request.',
  'linear.claudeOtherWorkspace':
    'Claude Code now uses a different Linear workspace. To use it, disconnect and connect again in Settings > Integrations > Linear.',
  'linear.claudeOtherUser':
    'Claude Code is now signed in to Linear as someone else. To use that account, disconnect and connect again in Settings > Integrations > Linear.',
  'linear.claudeUnsupported':
    'The Linear MCP server in Claude Code does not offer this. Add a Linear API key to use it.',
  'linear.claudeInvalid':
    'Orca did not send this to Linear because a value is missing, too long or no longer valid. Refresh, then try again.',
  'linear.claudeNotApplied':
    'Linear did not confirm the change, and the issue does not show it. Try again.',
  'linear.claudeUnconfirmed':
    'Linear did not answer, so this may have gone through. Check in Linear before you send it again.',
  'linear.claudeFailed': 'Could not read from Linear through Claude Code. Try again.'
} as const

export type ClaudeLinearErrorCode = keyof typeof CLAUDE_LINEAR_ERRORS

export function claudeLinearError(code: ClaudeLinearErrorCode): Error {
  return new Error(CLAUDE_LINEAR_ERRORS[code])
}
