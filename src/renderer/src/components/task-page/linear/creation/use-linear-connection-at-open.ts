import { useState } from 'react'
import { linearConnectionOf, type LinearConnectionChoice } from '#shared/linear/connection-choice'
import type { LinearTeam } from '#shared/linear/workspace-types'

/** The connection a create dialog opened on, so a later switch cannot redirect what it sends. */
export function useLinearConnectionAtOpen(
  open: boolean,
  teams: readonly LinearTeam[]
): LinearConnectionChoice | undefined {
  const connection = teams[0] ? linearConnectionOf(teams[0]) : undefined
  const [atOpen, setAtOpen] = useState(connection)
  if ((!open || !atOpen) && atOpen !== connection) {
    setAtOpen(connection)
  }
  return atOpen
}
