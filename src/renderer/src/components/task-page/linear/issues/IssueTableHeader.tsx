import type { TaskPageGroups } from '../../task-page-groups'
import { RailPageSortHeader } from '@/components/rail-page/RailPageSortHeader'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { LIST_TABLE_SPAN_TRACKS_CLASS } from '@/lib/list-interaction/list-table-layout'
import { GITHUB_TASK_HEADER_SURFACE_CLASS } from '../../task-page-source-context'
import type { LinearIssueSortField } from './task-page-linear-issue-sort'

export function TaskPageLinearIssueTableHeader({
  groups
}: {
  groups: Pick<TaskPageGroups, 'linearView' | 'linearListPage' | 'linearPresentation'>
}): React.JSX.Element {
  const t = useTranslate()
  const { linearSort } = groups.linearView
  const { handleLinearSort } = groups.linearListPage
  const { effectiveLinearDisplayProperties, linearIssueGridStyle } = groups.linearPresentation
  const columns: { field: LinearIssueSortField; label: string }[] = [
    { field: 'identifier', label: t('auto.components.TaskPage.37e7ee311e', 'Key') },
    { field: 'title', label: t('auto.components.TaskPage.b1eaa18ace', 'Issue') },
    { field: 'labels', label: t('auto.components.TaskPage.d0ca4aa1d0', 'Labels') },
    { field: 'team', label: t('auto.components.TaskPage.a98cbe7664', 'Team') },
    { field: 'state', label: t('auto.components.TaskPage.154b0fa623', 'Status') },
    { field: 'assignee', label: t('auto.components.TaskPage.d2a876ca53', 'Assignee') },
    { field: 'updated', label: t('auto.components.TaskPage.f362667d55', 'Updated') }
  ]
  return (
    // aria-sort needs a table; the rows are buttons, so only the header is one. `contents` keeps it sticky.
    <div role="table" className="contents">
      <div
        role="row"
        className={cn(
          'sticky top-0 z-30 grid h-8 items-center gap-3 border-b border-border/50 rail-page-row-gutter text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground max-lg:!hidden lg:grid-cols-[var(--linear-grid-template)] [&>span]:min-w-0',
          GITHUB_TASK_HEADER_SURFACE_CLASS,
          LIST_TABLE_SPAN_TRACKS_CLASS
        )}
        style={linearIssueGridStyle}
      >
        {columns
          .filter(
            ({ field }) =>
              field === 'identifier' ||
              field === 'title' ||
              effectiveLinearDisplayProperties.has(field)
          )
          .map(({ field, label }) => (
            <span
              key={field}
              role="columnheader"
              aria-sort={
                linearSort?.field !== field
                  ? 'none'
                  : linearSort.direction === 'asc'
                    ? 'ascending'
                    : 'descending'
              }
              className={field === 'assignee' ? 'flex justify-center' : undefined}
            >
              <RailPageSortHeader
                field={field}
                label={label}
                sort={linearSort}
                onSort={handleLinearSort}
              />
            </span>
          ))}
        <span role="columnheader" className="truncate">
          {t('auto.components.TaskPage.linearWorktreesColumn', 'Workspaces')}
        </span>
      </div>
    </div>
  )
}
