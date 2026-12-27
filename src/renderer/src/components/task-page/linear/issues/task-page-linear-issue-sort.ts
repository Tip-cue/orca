import type { RailPageSort, RailPageSortDirection } from '@/components/rail-page/RailPageSortHeader'
import { compareNumericLocaleText } from '#shared/i18n/locale-text-collators'
import type { LinearIssue } from '#shared/linear/issue-types'
import type { LinearDisplayProperty } from '#shared/linear/issue-view-resume-state'
import { linearStatusTypeRank } from '#shared/linear/status-section-order'

export type LinearIssueSortField =
  | 'identifier'
  | 'title'
  | Exclude<LinearDisplayProperty, 'priority'>
export type LinearIssueSort = RailPageSort<LinearIssueSortField>

/** Ascending, then descending, then back to the list's own ordering. */
export function nextLinearIssueSort(
  current: LinearIssueSort | null,
  field: LinearIssueSortField
): LinearIssueSort | null {
  if (current?.field !== field) {
    return { field, direction: 'asc' }
  }
  return current.direction === 'asc' ? { field, direction: 'desc' } : null
}

function sortKey(issue: LinearIssue, field: LinearIssueSortField): string | number {
  switch (field) {
    case 'identifier':
      return issue.identifier
    case 'title':
      return issue.title
    case 'labels':
      return issue.labels.join(', ')
    case 'team':
      return [issue.workspaceName, issue.team.name].filter(Boolean).join(' / ')
    case 'state':
      // Issues carry no position within a type, so the name keeps equal statuses together.
      return `${linearStatusTypeRank(issue.state.type)} ${issue.state.name}`
    case 'assignee':
      return issue.assignee?.displayName ?? ''
    case 'updated':
      return Date.parse(issue.updatedAt)
  }
}

function compareKeys(
  a: string | number,
  b: string | number,
  direction: RailPageSortDirection
): number {
  const aEmpty = a === '' || Number.isNaN(a)
  const bEmpty = b === '' || Number.isNaN(b)
  if (aEmpty || bEmpty) {
    return Number(aEmpty) - Number(bEmpty)
  }
  const delta =
    typeof a === 'number' && typeof b === 'number'
      ? a - b
      : compareNumericLocaleText(String(a), String(b))
  return direction === 'asc' ? delta : -delta
}

/** Empty values stay last in both directions, and ties keep the incoming order. */
export function sortLinearIssues(
  issues: LinearIssue[],
  sort: LinearIssueSort | null
): LinearIssue[] {
  if (!sort) {
    return issues
  }
  return issues
    .map((issue) => ({ issue, key: sortKey(issue, sort.field) }))
    .sort((a, b) => compareKeys(a.key, b.key, sort.direction))
    .map(({ issue }) => issue)
}
