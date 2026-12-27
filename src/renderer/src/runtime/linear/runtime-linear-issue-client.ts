import { linearConnectionOf, type LinearConnectionChoice } from '#shared/linear/connection-choice'
import type { LinearIssueUpdate } from '../../../../shared/work-items/issue-mutation-types'
import type { LinearComment, LinearIssue } from '../../../../shared/linear/issue-types'
import type {
  LinearCommentResult,
  LinearCreateIssueResult,
  LinearMutationResult
} from '../../../../shared/rpc-contract/linear/linear-rpc-results'
import { callRuntimeRpc } from '../rpc/calls/runtime-rpc-call'
import { getLinearRuntimeTarget } from './runtime-linear-client'
import type { RowLessSource as RuntimeLinearSettings } from '../hosts/selection/default-creation-host'

// Through Claude Code a host reads before a write, and again when no answer comes.
const WRITE_TIMEOUT_MS = 75_000

/** The issue as the user opened it: the host refuses the write if its connection has changed since. */
type OpenedLinearIssue = Pick<LinearIssue, 'id' | 'workspaceId' | 'viaClaude'>

export async function linearCreateIssue(
  settings: RuntimeLinearSettings,
  args: {
    teamId: string
    title: string
    description?: string
    workspaceId?: string
    parentIssueId?: string
    projectId?: string | null
    stateId?: string
    priority?: number
    assigneeId?: string | null
    labelIds?: string[]
    begunUnder?: LinearConnectionChoice
  }
): Promise<LinearCreateIssueResult> {
  const target = getLinearRuntimeTarget(settings)
  return target.kind === 'environment'
    ? callRuntimeRpc(target, 'linear.createIssue', args, {
        timeoutMs: WRITE_TIMEOUT_MS
      })
    : window.api.linear.createIssue(args)
}

export async function linearCreateSubIssue(
  settings: RuntimeLinearSettings,
  args: {
    parentIssueId: string
    teamId: string
    title: string
    description?: string
    workspaceId?: string
    projectId?: string | null
    begunUnder?: LinearConnectionChoice
  }
): Promise<LinearCreateIssueResult> {
  return linearCreateIssue(settings, args)
}

export async function linearGetIssue(
  settings: RuntimeLinearSettings,
  id: string,
  workspaceId?: string | null
): Promise<LinearIssue | null> {
  const target = getLinearRuntimeTarget(settings)
  return target.kind === 'environment'
    ? callRuntimeRpc(
        target,
        'linear.getIssue',
        { id, workspaceId: workspaceId ?? undefined },
        { timeoutMs: 30_000 }
      )
    : window.api.linear.getIssue({ id, workspaceId: workspaceId ?? undefined })
}

export async function linearUpdateIssue(
  settings: RuntimeLinearSettings,
  issue: OpenedLinearIssue,
  updates: LinearIssueUpdate
): Promise<LinearMutationResult> {
  const target = getLinearRuntimeTarget(settings)
  const args = {
    id: issue.id,
    updates,
    workspaceId: issue.workspaceId ?? undefined,
    begunUnder: linearConnectionOf(issue)
  }
  return target.kind === 'environment'
    ? callRuntimeRpc(target, 'linear.updateIssue', args, { timeoutMs: WRITE_TIMEOUT_MS })
    : window.api.linear.updateIssue(args)
}

export async function linearAddIssueComment(
  settings: RuntimeLinearSettings,
  issue: OpenedLinearIssue,
  body: string
): Promise<LinearCommentResult> {
  const target = getLinearRuntimeTarget(settings)
  const args = {
    issueId: issue.id,
    body,
    workspaceId: issue.workspaceId ?? undefined,
    begunUnder: linearConnectionOf(issue)
  }
  return target.kind === 'environment'
    ? callRuntimeRpc(target, 'linear.addIssueComment', args, { timeoutMs: WRITE_TIMEOUT_MS })
    : window.api.linear.addIssueComment(args)
}

export async function linearIssueComments(
  settings: RuntimeLinearSettings,
  issueId: string,
  workspaceId?: string | null
): Promise<LinearComment[]> {
  const target = getLinearRuntimeTarget(settings)
  return target.kind === 'environment'
    ? callRuntimeRpc(
        target,
        'linear.issueComments',
        { issueId, workspaceId: workspaceId ?? undefined },
        { timeoutMs: 30_000 }
      )
    : window.api.linear.issueComments({ issueId, workspaceId: workspaceId ?? undefined })
}
