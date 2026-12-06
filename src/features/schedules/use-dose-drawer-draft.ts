'use client'

import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { DoseOutcomeRecord } from './contract'
import {
  discardDoseDrawerDraft,
  doseTakenDraftKey,
  readDoseDrawerDraft,
  writeDoseDrawerDraft,
} from './dose-drawer-draft'

type Outcome = DoseOutcomeRecord['outcome']

/**
 * Unsaved dose drawer details for the session (#127, #120 store): which outcome the open
 * drawer had chosen, and Taken values under `takenKey`. Navigation keeps them; explicit dismissal
 * and a confirmed save discard them.
 */
export function useDoseDrawerDraft(doseId: string) {
  const client = useQueryClient()
  const takenKey = doseTakenDraftKey(doseId)
  const [initial] = useState(() => readDoseDrawerDraft(client, doseId))
  return {
    initial,
    takenKey,
    write(editor: Outcome | null) {
      writeDoseDrawerDraft(client, doseId, editor)
    },
    discard() {
      discardDoseDrawerDraft(client, doseId)
    },
  }
}
