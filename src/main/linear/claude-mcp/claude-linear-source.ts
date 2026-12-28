import { readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { LINEAR_ISSUE_LIST_MAX } from '#shared/linear/issue-read-limits'
import {
  LINEAR_CLOSED_STATE_TYPES,
  type LinearComment,
  type LinearIssue
} from '#shared/linear/issue-types'
import { claudeLinearError } from '#shared/linear/claude-linear-errors'
import type {
  LinearCollectionResult,
  LinearWorkspace,
  LinearWorkspaceSelection
} from '#shared/linear/workspace-types'
import { LINEAR_COMMENTS_CAP } from '#shared/linear/agent-access'
import { waitForPromiseWithSignal } from '#shared/concurrency/abort-signal-reason'
import { asPlainRecord } from '#shared/validation/plain-record'
import { replaceCredentialMetadataFile } from '../../credentials/credential-file-io'
import { ensureOrcaUserDir, orcaUserDir } from '../../credentials/orca-user-directory'
import { normalizeWorkspace } from '../accounts/linear-workspace-record'
import { linearConnectionChoice } from '../accounts/linear-connection-choice'
import type { LinearListFilter } from '../issues/linear-issue-listing'
import {
  claudeLinearIssueFilter,
  type ClaudeLinearIssueAttributes,
  type ClaudeLinearIssueFilter
} from './claude-linear-issue-filter'
import {
  parseClaudeLinearComment,
  parseClaudeLinearIssue,
  parseClaudeLinearPage,
  records,
  text
} from './claude-linear-output'
import { readClaudeLinearPages } from './claude-linear-pages'
import type { ClaudeLinearCall, ClaudeLinearWrite } from './claude-linear-session'

const ISSUE_FIELDS = {
  identifier: true,
  title: true,
  url: true,
  status: true,
  statusType: true,
  priority: true,
  team: true,
  project: true,
  assignee: { select: { id: true, name: true, displayName: true } },
  labels: { select: { id: true, name: true } },
  estimate: true,
  dueDate: true,
  createdAt: true,
  updatedAt: true,
  gitBranchName: true
}

/** Which workspace the user chose to read through Claude. It holds no credential: Claude keeps those. */
const choicePath = (): string => join(orcaUserDir(), 'linear-claude-mcp.json')

/** Whose Linear it is; `userId` is absent when an older Orca saved it. */
type SavedClaudeLinear = { workspace: LinearWorkspace; userId?: string }

export async function saveClaudeLinearChoice({
  workspace,
  userId
}: SavedClaudeLinear): Promise<void> {
  await ensureOrcaUserDir()
  await replaceCredentialMetadataFile(choicePath(), JSON.stringify({ ...workspace, userId }))
}

export async function clearClaudeLinearChoice(): Promise<void> {
  await rm(choicePath(), { force: true })
}

export async function savedClaudeLinear(): Promise<SavedClaudeLinear | null> {
  try {
    const saved: unknown = JSON.parse(await readFile(choicePath(), 'utf-8'))
    const workspace = normalizeWorkspace(saved)
    return (
      workspace && {
        workspace: { ...workspace, viaClaude: true },
        userId: text(asPlainRecord(saved)?.userId)
      }
    )
  } catch {
    return null
  }
}

let access = new AbortController()
/** Aborts once the user disconnects Claude or picks the key: take it before reading what is saved. */
export const claudeLinearAccess = (): AbortSignal => access.signal

/** Call after the saved state changed, so nothing that starts later still finds the old state. */
export async function withdrawClaudeLinearAccess(): Promise<void> {
  const { closeClaudeLinearSession } = await import('./claude-linear-session')
  access.abort(new Error('Not connected to Linear'))
  access = new AbortController()
  closeClaudeLinearSession()
}

export type ClaudeLinearScope = {
  workspaceId: LinearWorkspaceSelection | null | undefined
  signal?: AbortSignal
}

/** `unused` when Claude is not the source or reads another workspace, as for a key without that workspace. */
export async function readThroughClaude<T>(
  { workspaceId, signal }: ClaudeLinearScope,
  unused: T,
  read: (
    call: ClaudeLinearCall,
    workspace: LinearWorkspace,
    userId: string,
    write: ClaudeLinearWrite
  ) => Promise<T>
): Promise<T> {
  const connected = claudeLinearAccess()
  const live = signal ? AbortSignal.any([signal, connected]) : connected
  const saved = (await linearConnectionChoice()) === 'claude' ? await savedClaudeLinear() : null
  if (!saved || (workspaceId && workspaceId !== 'all' && workspaceId !== saved.workspace.id)) {
    return unused
  }
  const { workspace, userId } = saved
  const { withClaudeLinear } = await import('./claude-linear-session')
  let writeSent = false
  const reading = withClaudeLinear(
    async (call, viewer, write) => {
      if (viewer.workspace.id !== workspace.id) {
        throw claudeLinearError('linear.claudeOtherWorkspace')
      }
      if (userId && viewer.id !== userId) {
        throw claudeLinearError('linear.claudeOtherUser')
      }
      return read(call, { ...workspace, readOnly: viewer.workspace.readOnly }, viewer.id, write)
    },
    live,
    () => (writeSent = true)
  )
  return waitForPromiseWithSignal(reading, live).catch((error: unknown) => {
    // Linear may already have the change, so only its own outcome may be reported.
    if (writeSent) {
      return reading
    }
    throw error
  })
}

export function listClaudeLinearIssues(
  scope: ClaudeLinearScope,
  filter: LinearListFilter,
  limit: number,
  attributes?: ClaudeLinearIssueAttributes
): Promise<LinearCollectionResult<LinearIssue>> {
  return readThroughClaude<LinearCollectionResult<LinearIssue>>(
    scope,
    { items: [] },
    async (call, workspace, userId) => {
      const view =
        filter === 'all' || filter === 'open'
          ? { type: 'All' }
          : { type: 'User', userId, facet: filter === 'created' ? 'created' : 'assigned' }
      const statusType =
        filter === 'completed'
          ? { $is: LINEAR_CLOSED_STATE_TYPES }
          : { $not: LINEAR_CLOSED_STATE_TYPES }
      const matching = await claudeLinearIssueFilter(call, attributes)
      return matching
        ? readClaudeLinearIssuePages(call, workspace, view, limit, {
            filter: { ...(filter === 'all' ? {} : { statusType }), ...matching.filter },
            keep: matching.keep
          })
        : { items: [] }
    }
  )
}

/** The issues of one Linear view, newest change first, as the API path orders them. */
export function readClaudeLinearIssuePages(
  call: ClaudeLinearCall,
  workspace: LinearWorkspace,
  view: Record<string, unknown>,
  limit: number,
  matching?: ClaudeLinearIssueFilter
): Promise<LinearCollectionResult<LinearIssue>> {
  const filter = matching?.filter ?? {}
  return readClaudeLinearPages(
    call,
    'ListIssues',
    {
      view,
      orderBy: 'updatedAt',
      select: ISSUE_FIELDS,
      ...(Object.keys(filter).length > 0 ? { filter } : {})
    },
    'issues',
    (row) => parseClaudeLinearIssue(row, workspace),
    Math.min(limit, LINEAR_ISSUE_LIST_MAX),
    matching?.keep
  )
}

export function getClaudeLinearIssue(
  scope: ClaudeLinearScope,
  id: string
): Promise<LinearIssue | null> {
  return readThroughClaude<LinearIssue | null>(scope, null, (call, workspace) =>
    readClaudeLinearIssue(call, workspace, id)
  )
}

export async function readClaudeLinearIssue(
  call: ClaudeLinearCall,
  workspace: LinearWorkspace,
  id: string
): Promise<LinearIssue | null> {
  const { items } = parseClaudeLinearPage(
    await call('RetrieveEntities', {
      entities: [{ type: 'Issue', id }],
      selectByType: {
        Issue: {
          ...ISSUE_FIELDS,
          description: true,
          subIssues: {
            select: { identifier: true, title: true, url: true, status: true, statusType: true }
          }
        }
      }
    }),
    'entities',
    (row) => parseClaudeLinearIssue(row, workspace)
  )
  return items[0] ?? null
}

export function searchClaudeLinearIssues(
  scope: ClaudeLinearScope,
  query: string,
  limit: number
): Promise<LinearIssue[]> {
  const term = query.trim().slice(0, 200)
  return readThroughClaude<LinearIssue[]>(scope, [], async (call, workspace) =>
    term
      ? parseClaudeLinearPage(
          await call('SearchEntities', {
            queries: [term],
            entityType: 'Issue',
            selectByType: { Issue: ISSUE_FIELDS }
          }),
          'results',
          (row) => parseClaudeLinearIssue(row, workspace)
        ).items.slice(0, limit)
      : []
  )
}

export function getClaudeLinearComments(
  scope: ClaudeLinearScope,
  issueId: string
): Promise<LinearComment[]> {
  return readThroughClaude<LinearComment[]>(scope, [], (call) =>
    readClaudeLinearComments(call, issueId)
  )
}

export async function readClaudeLinearComments(
  call: ClaudeLinearCall,
  issueId: string
): Promise<LinearComment[]> {
  const { items } = await readClaudeLinearPages(
    async (tool, { skip, limit }) => {
      const reply = await call(tool, {
        entities: [{ type: 'Issue', id: issueId }],
        selectByType: {
          Issue: {
            comments: {
              offset: skip,
              limit,
              select: { body: true, createdAt: true, author: true, authorName: true }
            }
          }
        }
      })
      return records(asPlainRecord(reply)?.entities)[0]?.comments
    },
    'RetrieveEntities',
    {},
    'items',
    (comment) => [comment, ...records(comment.replies)].flatMap(parseClaudeLinearComment),
    LINEAR_COMMENTS_CAP
  )
  return items.sort((a, b) => a.createdAt.localeCompare(b.createdAt))
}
