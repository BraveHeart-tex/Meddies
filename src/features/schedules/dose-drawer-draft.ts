import type { QueryClient } from '@tanstack/react-query'
import { discardSessionFormDraft, readSessionDraft, writeSessionDraft } from '@/lib/session-drafts'
import type { DoseOutcomeRecord } from './contract'

type Outcome = DoseOutcomeRecord['outcome']
export type DoseDrawerDraft = { editor: Outcome | null }

/**
 * The dose drawer's session draft store (#127, #120): which outcome the drawer had chosen under
 * `dose-drawer:ID`, and Taken values under `dose-taken:ID`. The only module that spells the keys.
 */
export const doseTakenDraftKey = (doseId: string) => `dose-taken:${doseId}`
const doseDrawerDraftKey = (doseId: string) => `dose-drawer:${doseId}`

export function readDoseDrawerDraft(client: QueryClient, doseId: string) {
  return readSessionDraft<DoseDrawerDraft>(client, doseDrawerDraftKey(doseId))
}

export function writeDoseDrawerDraft(client: QueryClient, doseId: string, editor: Outcome | null) {
  writeSessionDraft(client, doseDrawerDraftKey(doseId), { editor })
}

export function discardDoseDrawerDraft(client: QueryClient, doseId: string) {
  discardSessionFormDraft(client, doseDrawerDraftKey(doseId))
  discardSessionFormDraft(client, doseTakenDraftKey(doseId))
}
