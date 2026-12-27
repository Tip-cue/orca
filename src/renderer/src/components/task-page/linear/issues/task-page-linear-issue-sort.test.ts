import { expect, it } from 'vitest'
import type { LinearIssue } from '#shared/linear/issue-types'
import { sortLinearIssues, type LinearIssueSortField } from './task-page-linear-issue-sort'

function issue(
  identifier: string,
  state: [type: string, name: string],
  updatedAt: string,
  assignee?: string
): LinearIssue {
  return {
    id: identifier,
    identifier,
    title: 'Same title',
    url: '',
    state: { type: state[0], name: state[1], color: '' },
    team: { id: 'team', name: 'Team', key: 'ABC' },
    labels: [],
    labelIds: [],
    priority: 0,
    updatedAt,
    ...(assignee ? { assignee: { id: assignee, displayName: assignee } } : {})
  }
}

const issues = [
  issue('ABC-10', ['completed', 'Done'], '2026-01-02T00:00:00Z', 'Bo'),
  issue('ABC-9', ['started', 'In Review'], ''),
  issue('ABC-100', ['backlog', 'Later'], '2026-01-01T23:00:00-05:00', 'Al'),
  issue('ABC-2', ['started', 'In Progress'], '2025-12-31T00:00:00Z', 'Bo')
]

it('orders issues by meaning, with empty values last both ways and ties left alone', () => {
  const order = (field: LinearIssueSortField, direction: 'asc' | 'desc'): string =>
    sortLinearIssues(issues, { field, direction })
      .map(({ identifier }) => identifier.slice(4))
      .join(' ')

  expect(order('identifier', 'asc')).toBe('2 9 10 100')
  expect(order('identifier', 'desc')).toBe('100 10 9 2')
  expect(order('state', 'asc')).toBe('100 2 9 10')
  expect(order('state', 'desc')).toBe('10 9 2 100')
  expect(order('updated', 'asc')).toBe('2 10 100 9')
  expect(order('updated', 'desc')).toBe('100 10 2 9')
  expect(order('assignee', 'asc')).toBe('100 10 2 9')
  expect(order('assignee', 'desc')).toBe('10 2 100 9')
  expect(order('title', 'desc')).toBe('10 9 100 2')
})
