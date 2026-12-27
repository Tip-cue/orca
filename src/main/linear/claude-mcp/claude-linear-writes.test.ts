import { afterAll, beforeEach, expect, it, vi } from 'vitest'
import { records } from './claude-linear-output'
import { closeClaudeLinearSession, writeReply } from './claude-linear-session'
import {
  addClaudeLinearComment,
  createClaudeLinearIssue,
  updateClaudeLinearIssue
} from './claude-linear-writes'

const uuid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const [ISSUE, TEAM, DOING, DONE, BUG, CHORE, USER] = [1, 2, 3, 4, 5, 6, 7].map(uuid)
const UNCONFIRMED = expect.stringContaining('may have gone through')

type Args = Record<string, unknown>
type Ask = (tool: string, input: Args) => Promise<{ behavior: string }>

/** An invented Linear, reached through a Claude Code process that can stop before it answers. */
const linear = vi.hoisted(
  (): {
    issue: Record<string, unknown>
    comments: Record<string, unknown>[]
    created: Record<string, unknown>[]
    sent: [string, unknown][]
    next: 'answer' | 'refuse' | 'dropAfter' | 'dropBefore'
    ask: unknown
  } => ({ issue: {}, comments: [], created: [], sent: [], next: 'answer', ask: undefined })
)

vi.mock('../../credentials/orca-user-directory', async () => {
  const { mkdtempSync, writeFileSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const dir = mkdtempSync(join(tmpdir(), 'orca-claude-linear-'))
  writeFileSync(
    join(dir, 'linear-claude-mcp.json'),
    JSON.stringify({
      id: 'org-1',
      organizationId: 'org-1',
      organizationName: 'Example',
      displayName: 'sam',
      email: null
    })
  )
  return { orcaUserDir: () => dir, ensureOrcaUserDir: async () => undefined }
})
vi.mock('../accounts/linear-account-client', () => ({
  getStatus: async () => ({ connected: false, viewer: null })
}))
vi.mock('./claude-linear-invocation', () => ({
  claudeLinearInvocation: async () => ({ command: 'claude', prefixArgs: [], env: {} })
}))
vi.mock('../../claude/claude-stream-json-connection', () => ({
  openClaudeStreamJsonConnection: async (_launch: unknown, handlers: { canUseTool: unknown }) => {
    linear.ask = handlers.canUseTool
    const connection = {
      closed: false,
      close: async () => (connection.closed = true),
      mcpServerStatus: async () => [
        {
          name: 'Linear',
          status: 'connected',
          tools: [...READS, ...WRITES, 'DeleteIssue', 'BulkUpdateIssue', 'UpdateProject'].map(
            (name) => ({ name })
          )
        }
      ],
      mcp: {
        callTool: async (name: string, args: Args) => {
          const tool = name.split('__').pop() ?? ''
          if (!WRITES.includes(tool)) {
            return { structuredContent: read(tool, args) }
          }
          linear.sent.push([tool, args])
          const { next } = linear
          if (next === 'refuse') {
            return {
              isError: true,
              content: [{ type: 'text', text: '{"message":"Labels are exclusive"}' }]
            }
          }
          const reply = next === 'dropBefore' ? {} : write(tool, args)
          if (next !== 'answer') {
            throw new Error('Claude Code exited')
          }
          return { structuredContent: reply }
        }
      }
    }
    return connection
  }
}))

const WRITES = ['UpdateIssue', 'CreateIssue', 'PostComment']
const READS = ['GetCurrentUser', 'ListIssues', 'RetrieveEntities', 'SearchEntities']

function read(tool: string, args: Args): Args {
  if (tool === 'GetCurrentUser') {
    return {
      user: { id: USER, displayName: 'sam', organization: { id: 'org-1', name: 'Example' } }
    }
  }
  if (tool === 'ListIssues') {
    return { issues: linear.created, page: { hasMore: false } }
  }
  const [{ type, id }] = records(args.entities)
  const issueStates = [
    { id: DOING, name: 'Doing', stateType: 'started' },
    { id: DONE, name: 'Done', stateType: 'completed' }
  ]
  return {
    entities:
      type === 'Team'
        ? [{ id: TEAM, issueStates }]
        : [linear.issue, ...linear.created]
            .filter((issue) => issue.id === id)
            .map((issue) => ({ ...issue, comments: { items: linear.comments } }))
  }
}

function write(tool: string, args: Args): Args {
  if (tool === 'PostComment') {
    const comment = { id: uuid(90 + linear.comments.length), body: args.body, createdAt: AT }
    linear.comments.push(comment)
    return { comment }
  }
  if (tool === 'CreateIssue') {
    const issue = { ...linear.issue, id: uuid(80), identifier: 'DEMO-80', title: args.title }
    linear.created.push(issue)
    return { issue: { id: issue.id, identifier: issue.identifier } }
  }
  if (args.state) {
    Object.assign(linear.issue, { status: 'Done', statusType: 'completed' })
  }
  return { issue: { id: ISSUE } }
}

const AT = '2026-01-02T00:00:00.000Z'

beforeEach(() => {
  closeClaudeLinearSession()
  Object.assign(linear, {
    issue: {
      id: ISSUE,
      identifier: 'DEMO-1',
      title: 'Water the office plants',
      url: 'https://linear.app/example/issue/DEMO-1',
      status: 'Doing',
      statusType: 'started',
      team: { id: TEAM, name: 'Demo', key: 'DEMO' },
      labels: [BUG, CHORE].map((id) => ({ id, name: id })),
      updatedAt: AT
    },
    comments: [{ id: uuid(9), body: 'Done', createdAt: AT }],
    created: [],
    sent: [],
    next: 'answer'
  })
})
afterAll(closeClaudeLinearSession)

it('sends only what changed, and labels as a change that keeps the others', async () => {
  const label = uuid(8)
  await updateClaudeLinearIssue(ISSUE, { priority: 2 })
  await updateClaudeLinearIssue(ISSUE, { assigneeId: null, estimate: 3 })
  await updateClaudeLinearIssue(ISSUE, { labelIds: [label], addedLabelIds: [label] })
  await updateClaudeLinearIssue(ISSUE, { labelIds: [CHORE, label] })
  await updateClaudeLinearIssue(ISSUE, { labelIds: [BUG, CHORE] })
  const issue = { id: ISSUE }
  expect(linear.sent.map(([, args]) => args)).toEqual([
    { issue, priority: 2 },
    { issue, assignee: null, estimate: { points: 3 } },
    { issue, labels: [{ type: 'add', ids: [label] }] },
    {
      issue,
      labels: [
        { type: 'add', ids: [label] },
        { type: 'remove', ids: [BUG] }
      ]
    }
  ])
})

it('finds a write that arrived although Claude Code never answered, and never repeats it', async () => {
  linear.next = 'dropAfter'
  expect(await updateClaudeLinearIssue(ISSUE, { stateId: DONE })).toEqual({ ok: true })
  // The same text is already there once, so only a new comment counts.
  expect(await addClaudeLinearComment(ISSUE, 'Done')).toEqual({ ok: true, id: uuid(91) })
  expect(await createClaudeLinearIssue({ teamId: TEAM, title: 'Buy a can' })).toMatchObject({
    ok: true,
    identifier: 'DEMO-80'
  })
  expect(linear.sent.map(([tool]) => tool)).toEqual(['UpdateIssue', 'PostComment', 'CreateIssue'])
})

it('says a write may have gone through when that cannot be settled', async () => {
  linear.next = 'dropBefore'
  expect(await updateClaudeLinearIssue(ISSUE, { stateId: DONE })).toEqual({
    ok: false,
    error: expect.stringContaining('the issue does not show it')
  })
  for (const unsettled of [
    updateClaudeLinearIssue(ISSUE, { parentId: uuid(20) }),
    addClaudeLinearComment(ISSUE, 'Done'),
    createClaudeLinearIssue({ teamId: TEAM, title: 'Buy a can' })
  ]) {
    expect(await unsettled).toEqual({ ok: false, error: UNCONFIRMED })
  }
  expect(linear.sent).toHaveLength(4)
})

it('passes on what Linear refused and sends nothing for an invalid value or another workspace', async () => {
  linear.next = 'refuse'
  expect(await updateClaudeLinearIssue(ISSUE, { addedLabelIds: [uuid(8)] })).toEqual({
    ok: false,
    error: 'Labels are exclusive'
  })
  linear.sent = []
  for (const refused of [
    updateClaudeLinearIssue('DEMO-1', { priority: 1 }),
    updateClaudeLinearIssue(ISSUE, { stateId: 'Done' }),
    updateClaudeLinearIssue(ISSUE, { priority: 9 }),
    updateClaudeLinearIssue(ISSUE, { title: 'x'.repeat(513) }),
    updateClaudeLinearIssue(ISSUE, { priority: 1 }, 'org-2'),
    createClaudeLinearIssue({ teamId: 'Demo', title: 'Buy a can' }),
    addClaudeLinearComment(ISSUE, ' ')
  ]) {
    expect(await refused).toMatchObject({ ok: false })
  }
  expect(linear.sent).toEqual([])
})

it('lets Claude Code run only the tools Orca uses', async () => {
  await updateClaudeLinearIssue(ISSUE, { priority: 2 })
  const ask: Ask = async (tool, input) =>
    typeof linear.ask === 'function' ? linear.ask(`mcp__Linear__${tool}`, input) : undefined
  for (const tool of [...READS, ...WRITES]) {
    expect(await ask(tool, {})).toMatchObject({ behavior: 'allow' })
  }
  for (const tool of ['DeleteIssue', 'BulkUpdateIssue', 'UpdateProject']) {
    expect(await ask(tool, {})).toMatchObject({ behavior: 'deny' })
  }
})

it('treats silence and a lost connection as no answer, but not a refusal', async () => {
  const failed = (text: string) =>
    writeReply(Promise.resolve({ isError: true, content: [{ type: 'text', text }] }))
  await expect(writeReply(new Promise(() => {}), 1)).rejects.toThrow('did not answer')
  await expect(failed('Request timed out')).rejects.toThrow('did not answer')
  await expect(failed('Title is too long')).rejects.toThrow('Title is too long')
  expect(await writeReply(Promise.resolve({ content: [{ type: 'text', text: 'ok' }] }))).toBeNull()
})
