import { setImmediate } from 'node:timers/promises'
import { afterAll, beforeEach, expect, it, vi } from 'vitest'
import { acquire, release } from '../requests/linear-request-concurrency'
import { records } from './claude-linear-output'
import {
  closeClaudeLinearSession,
  renewClaudeLinearSession,
  writeReply
} from './claude-linear-session'
import {
  clearClaudeLinearChoice,
  saveClaudeLinearChoice,
  savedClaudeLinear,
  withdrawClaudeLinearAccess
} from './claude-linear-source'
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
    userId: string
    beforeAnswer: (tool: string) => Promise<void> | void
  } => ({
    issue: {},
    comments: [],
    created: [],
    sent: [],
    next: 'answer',
    ask: undefined,
    userId: '',
    beforeAnswer: () => undefined
  })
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
  writeFileSync(join(dir, 'linear-connection.json'), JSON.stringify({ choice: 'claude' }))
  return { orcaUserDir: () => dir, ensureOrcaUserDir: async () => undefined }
})
vi.mock('../accounts/linear-account-client', () => ({}))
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
            await linear.beforeAnswer(tool)
            return { structuredContent: read(tool, args) }
          }
          linear.sent.push([tool, args])
          const { next } = linear
          await linear.beforeAnswer(tool)
          if (connection.closed) {
            throw new Error('Claude Code exited')
          }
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
      user: {
        id: linear.userId,
        displayName: 'sam',
        organization: { id: 'org-1', name: 'Example' }
      }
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
    next: 'answer',
    userId: USER,
    beforeAnswer: () => undefined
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

const writeEach = [
  () => updateClaudeLinearIssue(ISSUE, { stateId: DONE }),
  () => addClaudeLinearComment(ISSUE, 'Done'),
  () => createClaudeLinearIssue({ teamId: TEAM, title: 'Buy a can' })
]

it('reports what became of a write that was already sent when Claude is disconnected', async () => {
  linear.beforeAnswer = async (tool) => {
    if (WRITES.includes(tool)) {
      await withdrawClaudeLinearAccess()
      await setImmediate()
    }
  }
  for (const write of writeEach) {
    expect(await write()).toMatchObject({ ok: true })
  }
  linear.next = 'dropAfter'
  for (const write of writeEach) {
    expect(await write()).toEqual({ ok: false, error: UNCONFIRMED })
  }
  expect(linear.sent).toHaveLength(6)
})

it('sends nothing when Claude is disconnected or signed in as someone else before the write', async () => {
  for (const interrupt of [
    withdrawClaudeLinearAccess,
    () => {
      linear.userId = uuid(70)
      renewClaudeLinearSession()
    }
  ]) {
    for (const write of writeEach) {
      linear.userId = USER
      closeClaudeLinearSession()
      linear.beforeAnswer = async (tool) => {
        if (tool !== 'GetCurrentUser') {
          linear.beforeAnswer = () => undefined
          await interrupt()
        }
      }
      expect(await write()).toMatchObject({ ok: false })
    }
  }
  expect(linear.sent).toEqual([])
})

it('sends nothing when Claude is disconnected while a new process opens for the write', async () => {
  for (const write of writeEach) {
    linear.beforeAnswer = (tool) => {
      if (tool === 'GetCurrentUser') {
        return
      }
      renewClaudeLinearSession()
      linear.beforeAnswer = async (next) => {
        expect(next).toBe('GetCurrentUser')
        linear.beforeAnswer = () => undefined
        await withdrawClaudeLinearAccess()
      }
    }
    expect(await write()).toEqual({ ok: false, error: 'Not connected to Linear' })
  }
  await setImmediate()
  expect(linear.sent).toEqual([])
})

it('finds a change that arrived while a disconnect has only cleared what is saved', async () => {
  const saved = await savedClaudeLinear()
  linear.next = 'dropAfter'
  let reads = 0
  linear.beforeAnswer = async (tool) => {
    // The issue before the change, then the issue after it; its team's states are still to come.
    if (tool === 'RetrieveEntities' && ++reads === 2) {
      await clearClaudeLinearChoice()
    }
  }
  const updated = await updateClaudeLinearIssue(ISSUE, { stateId: DONE })
  if (saved) {
    await saveClaudeLinearChoice(saved)
  }
  expect(updated).toEqual({ ok: true })
})

it('drops a write that still waits for its turn when Claude is disconnected', async () => {
  for (const write of writeEach) {
    let turns: Promise<void>[] = []
    linear.beforeAnswer = (tool) => {
      if (tool !== 'GetCurrentUser' && turns.length === 0) {
        // Three free turns now, and the one this read gives back.
        turns = Array.from({ length: 4 }, () => acquire())
      }
    }
    const written = write()
    await vi.waitFor(() => expect(turns).toHaveLength(4))
    await Promise.all(turns)
    await setImmediate()
    await withdrawClaudeLinearAccess()
    turns.forEach(release)
    expect(await written).toEqual({ ok: false, error: 'Not connected to Linear' })
  }
  expect(linear.sent).toEqual([])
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
