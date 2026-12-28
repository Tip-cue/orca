import { randomUUID } from 'node:crypto'
import { claudeLinearError } from '#shared/linear/claude-linear-errors'
import type { LinearIssue } from '#shared/linear/issue-types'
import type { LinearWorkspace } from '#shared/linear/workspace-types'
import { errorMessage } from '#shared/errors/error-message'
import { asPlainRecord } from '#shared/validation/plain-record'
import type { LinearIssueUpdate } from '#shared/work-items/issue-mutation-types'
import { readClaudeLinearTeamStates } from './claude-linear-browse'
import { LinearToolError, text } from './claude-linear-output'
import type { ClaudeLinearCall, ClaudeLinearWrite } from './claude-linear-session'
import {
  readClaudeLinearComments,
  readClaudeLinearIssue,
  readClaudeLinearIssuePages,
  readThroughClaude
} from './claude-linear-source'

// Every write reads first: that proves the ids and a process that answers, and gives what to compare
// with if no answer comes. The write itself is sent once.

type Failure = { ok: false; error: string }
type NewIssue = {
  teamId: string
  title: string
  description?: string
  parentId?: string
  projectId?: string | null
  stateId?: string
  priority?: number
  estimate?: number | null
  dueDate?: string | null
  assigneeId?: string | null
  labelIds?: string[]
}

const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i
const TITLE_MAX = 512
const COMMENT_MAX = 100_000
const DESCRIPTION_MAX = 500_000
const RECENT_ISSUES = 20

function checked<T>(value: T, valid: boolean): T {
  if (!valid) {
    throw claudeLinearError('linear.claudeInvalid')
  }
  return value
}
const uuid = (id: string): string => checked(id, UUID.test(id))
const ref = (id: string): { id: string } => ({ id: uuid(id) })
const refOrNull = (id: string | null): { id: string } | null => (id === null ? null : ref(id))

const titleOf = (title: string): string =>
  checked(title, title.trim() !== '' && title.length <= TITLE_MAX)
const descriptionOf = (value: string): string => checked(value, value.length <= DESCRIPTION_MAX)
const priorityOf = (value: number): number =>
  checked(value, Number.isInteger(value) && value >= 0 && value <= 4)
const pointsOf = (points: number | null): { points: number } | null =>
  points === null ? null : { points: checked(points, Number.isInteger(points) && points >= 0) }
const dateOf = (date: string | null): { date: string } | null =>
  date === null
    ? null
    : { date: checked(date, /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(date))) }

function labelChange(
  { labelIds, addedLabelIds = [], removedLabelIds = [] }: LinearIssueUpdate,
  current: string[]
): { add: string[]; remove: string[] } {
  return addedLabelIds.length > 0 || removedLabelIds.length > 0 || !labelIds
    ? { add: addedLabelIds, remove: removedLabelIds }
    : {
        add: labelIds.filter((id) => !current.includes(id)),
        remove: current.filter((id) => !labelIds.includes(id))
      }
}

/** Only the changed fields. Labels go as additions and removals, so the others stay. */
export function claudeLinearUpdateArgs(
  id: string,
  updates: LinearIssueUpdate,
  currentLabelIds: string[]
): Record<string, unknown> | null {
  const { add, remove } = labelChange(updates, currentLabelIds)
  const labels = [
    ...(add.length > 0 ? [{ type: 'add', ids: add.map(uuid) }] : []),
    ...(remove.length > 0 ? [{ type: 'remove', ids: remove.map(uuid) }] : [])
  ]
  const changes = {
    ...(updates.stateId !== undefined ? { state: ref(updates.stateId) } : {}),
    ...(updates.title !== undefined ? { title: titleOf(updates.title) } : {}),
    ...(updates.description !== undefined
      ? { description: descriptionOf(updates.description) }
      : {}),
    ...(updates.assigneeId !== undefined ? { assignee: refOrNull(updates.assigneeId) } : {}),
    ...(updates.priority !== undefined ? { priority: priorityOf(updates.priority) } : {}),
    ...(updates.estimate !== undefined ? { estimate: pointsOf(updates.estimate) } : {}),
    ...(updates.dueDate !== undefined ? { dueDate: dateOf(updates.dueDate) } : {}),
    ...(updates.projectId !== undefined ? { project: refOrNull(updates.projectId) } : {}),
    ...(updates.parentId !== undefined ? { parent: refOrNull(updates.parentId) } : {}),
    ...(labels.length > 0 ? { labels } : {})
  }
  return Object.keys(changes).length > 0 ? { issue: ref(id), ...changes } : null
}

function createArgs(issue: NewIssue): Record<string, unknown> {
  return {
    team: ref(issue.teamId),
    title: titleOf(issue.title),
    ...(issue.description ? { description: descriptionOf(issue.description) } : {}),
    ...(issue.stateId ? { state: ref(issue.stateId) } : {}),
    ...(issue.priority !== undefined ? { priority: priorityOf(issue.priority) } : {}),
    ...(issue.assigneeId ? { assignee: ref(issue.assigneeId) } : {}),
    ...(issue.labelIds?.length ? { labels: issue.labelIds.map(ref) } : {}),
    ...(issue.projectId ? { project: ref(issue.projectId) } : {}),
    ...(issue.parentId ? { parent: ref(issue.parentId) } : {}),
    ...(typeof issue.estimate === 'number' ? { estimate: pointsOf(issue.estimate) } : {}),
    ...(issue.dueDate ? { dueDate: dateOf(issue.dueDate) } : {})
  }
}

/** Whether the issue now holds every change; false also when Orca cannot tell. */
async function holdsUpdate(
  call: ClaudeLinearCall,
  issue: LinearIssue,
  updates: LinearIssueUpdate
): Promise<boolean> {
  const { add, remove } = labelChange(updates, issue.labelIds)
  const state =
    updates.stateId === undefined
      ? issue.state
      : (await readClaudeLinearTeamStates(call, issue.team.id)).find(
          ({ id }) => id === updates.stateId
        )
  const same = <T>(wanted: T | undefined, now: T): boolean => wanted === undefined || wanted === now
  return (
    updates.parentId === undefined &&
    state?.name === issue.state.name &&
    state.type === issue.state.type &&
    same(updates.title?.trim(), issue.title) &&
    same(updates.description?.trim(), (issue.description ?? '').trim()) &&
    same(updates.assigneeId, issue.assignee?.id ?? null) &&
    same(updates.priority, issue.priority) &&
    same(updates.estimate, issue.estimate ?? null) &&
    same(updates.dueDate, issue.dueDate?.slice(0, 10) ?? null) &&
    same(updates.projectId, issue.project?.id ?? null) &&
    add.every((id) => issue.labelIds.includes(id)) &&
    !remove.some((id) => issue.labelIds.includes(id))
  )
}

/** Null when Claude is not the source, so the caller keeps its not-connected answer. */
async function writeThroughClaude<T>(
  workspaceId: string | null | undefined,
  write: (
    call: ClaudeLinearCall,
    send: (...args: Parameters<ClaudeLinearWrite>) => Promise<{
      reply: Record<string, unknown> | null
      answered: boolean
    }>,
    workspace: LinearWorkspace,
    userId: string
  ) => Promise<T>
): Promise<T | Failure | null> {
  try {
    return await readThroughClaude<T | null>(
      { workspaceId: null },
      null,
      async (call, workspace, userId, sendOnce) => {
        // Checked here, because a read of another workspace counts as not connected.
        if (workspaceId && workspaceId !== workspace.id) {
          throw claudeLinearError('linear.claudeOtherWorkspace')
        }
        const { UnansweredLinearWrite } = await import('./claude-linear-session')
        return write(
          call,
          (tool, args) =>
            sendOnce(tool, args).then(
              (reply) => ({ reply, answered: true }),
              (error: unknown) => {
                if (error instanceof UnansweredLinearWrite) {
                  return { reply: null, answered: false }
                }
                throw error
              }
            ),
          workspace,
          userId
        )
      }
    )
  } catch (error) {
    return {
      ok: false,
      error: (error instanceof LinearToolError && error.detail) || errorMessage(error)
    }
  }
}

export function updateClaudeLinearIssue(
  id: string,
  updates: LinearIssueUpdate,
  workspaceId?: string | null
): Promise<{ ok: true } | Failure | null> {
  return writeThroughClaude<{ ok: true }>(workspaceId, async (call, send, workspace) => {
    const before = await readClaudeLinearIssue(call, workspace, uuid(id))
    if (!before) {
      throw claudeLinearError('linear.claudeInvalid')
    }
    const args = claudeLinearUpdateArgs(id, updates, before.labelIds)
    if (args && !(await send('UpdateIssue', args)).answered) {
      const after = await readClaudeLinearIssue(call, workspace, id).catch(() => null)
      const applied = after && (await holdsUpdate(call, after, updates).catch(() => null))
      if (!applied) {
        // Linear may store Markdown in its own style, so changed text that differs settles nothing.
        const settled =
          applied === false &&
          updates.parentId === undefined &&
          after?.description === before.description
        throw claudeLinearError(settled ? 'linear.claudeNotApplied' : 'linear.claudeUnconfirmed')
      }
    }
    return { ok: true }
  })
}

export function addClaudeLinearComment(
  issueId: string,
  body: string,
  workspaceId?: string | null
): Promise<{ ok: true; id: string } | Failure | null> {
  return writeThroughClaude<{ ok: true; id: string }>(workspaceId, async (call, send) => {
    checked(body, body.trim() !== '' && body.length <= COMMENT_MAX)
    const before = new Set(
      (await readClaudeLinearComments(call, uuid(issueId))).map((comment) => comment.id)
    )
    const { reply, answered } = await send('PostComment', {
      target: { type: 'Issue', id: issueId },
      body
    })
    if (answered) {
      const comment = asPlainRecord(reply?.comment) ?? reply
      return { ok: true, id: text(comment?.id) ?? randomUUID() }
    }
    const posted = (await readClaudeLinearComments(call, issueId).catch(() => [])).find(
      (comment) => !before.has(comment.id) && comment.body.trim() === body.trim()
    )
    if (!posted) {
      throw claudeLinearError('linear.claudeUnconfirmed')
    }
    return { ok: true, id: posted.id }
  })
}

type CreatedIssue = { ok: true; id: string; identifier: string; title: string; url: string }

export function createClaudeLinearIssue(
  issue: NewIssue,
  workspaceId?: string | null
): Promise<CreatedIssue | Failure | null> {
  return writeThroughClaude<CreatedIssue>(workspaceId, async (call, send, workspace, userId) => {
    const args = createArgs(issue)
    const myLatest = async (): Promise<LinearIssue[]> =>
      (
        await readClaudeLinearIssuePages(
          call,
          workspace,
          { type: 'User', userId, facet: 'created' },
          RECENT_ISSUES
        )
      ).items
    const before = new Set((await myLatest()).map(({ id }) => id))
    const { reply, answered } = await send('CreateIssue', args)
    const row = asPlainRecord(reply?.issue) ?? reply
    const id = text(row?.id)
    const created = await (
      id
        ? readClaudeLinearIssue(call, workspace, id)
        : myLatest().then((issues) =>
            issues.find(
              (found) =>
                !before.has(found.id) &&
                found.title === issue.title.trim() &&
                found.team.id === issue.teamId
            )
          )
    ).catch(() => null)
    if (created) {
      const { id: createdId, identifier, title, url } = created
      return { ok: true, id: createdId, identifier, title, url }
    }
    const identifier = text(row?.identifier)
    if (id && identifier) {
      return { ok: true, id, identifier, title: issue.title, url: text(row?.url) ?? '' }
    }
    throw answered
      ? new Error('Issue was created but could not be retrieved')
      : claudeLinearError('linear.claudeUnconfirmed')
  })
}
