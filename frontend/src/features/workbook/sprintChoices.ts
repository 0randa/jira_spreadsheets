// The sprint picker's options, kept out of WorksheetChooser.tsx so the
// component file only exports components (React fast refresh needs that).
import type { SprintOption } from '../../../../shared/api'

/** One sprint in the picker. Select greys out an option with isDisabled. */
export type SprintChoice = { label: string; value: number; name: string; isDisabled: boolean }

/**
 * Turns a sprint into a picker option.
 * a sprint that already has a capacity sheet can't be picked again
 *
 * @param sprint the sprint from listSprints
 * @param usedSprintIds sprints that already have a sheet
 * @returns the option, its label says why it's disabled
 */
const toChoice = (sprint: SprintOption, usedSprintIds: number[]): SprintChoice => {
  const isUsed = usedSprintIds.includes(sprint.id)
  return {
    label: isUsed ? `${sprint.name} (already has a sheet)` : sprint.name,
    value: sprint.id,
    name: sprint.name,
    isDisabled: isUsed,
  }
}

/**
 * Groups sprints by state for the picker, active first.
 *
 * @param sprints the sprints from listSprints
 * @param usedSprintIds sprints that already have a sheet
 * @returns one group per state that has sprints
 */
export const sprintGroups = (sprints: SprintOption[], usedSprintIds: number[]) =>
  (['active', 'future', 'closed'] as const)
    .map(state => ({
      label: state[0].toUpperCase() + state.slice(1),
      options: sprints.filter(sprint => sprint.state === state)
        .map(sprint => toChoice(sprint, usedSprintIds)),
    }))
    .filter(group => group.options.length > 0)

/**
 * Picks the sprint the picker starts on: the active one, if it has no sheet yet.
 *
 * @param sprints the sprints from listSprints
 * @param usedSprintIds sprints that already have a sheet
 * @returns the starting choice, or null to make the user pick
 */
export const defaultSprintChoice = (sprints: SprintOption[], usedSprintIds: number[]): SprintChoice | null => {
  const active = sprints.find(sprint => sprint.state === 'active' && !usedSprintIds.includes(sprint.id))
  if (!active) return null
  return toChoice(active, usedSprintIds)
}
