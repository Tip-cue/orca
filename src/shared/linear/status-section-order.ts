const workflowTypes = ['triage', 'backlog', 'unstarted', 'started', 'completed', 'canceled']
const workflowRank = new Map(workflowTypes.map((type, rank) => [type, rank]))

export function linearStatusTypeRank(type: string): number {
  return workflowRank.get(type) ?? workflowRank.size
}

type StatusSection = { issues: readonly { state: { type: string } }[] }

export function orderLinearStatusSections<T extends StatusSection>(sections: readonly T[]): T[] {
  const ranked = sections.map((section) => {
    // A status name shared by several teams can represent different workflow types.
    let rank = workflowRank.size
    for (const issue of section.issues) {
      rank = Math.min(rank, linearStatusTypeRank(issue.state.type))
    }
    return { section, rank }
  })
  return ranked.sort((a, b) => a.rank - b.rank).map(({ section }) => section)
}
