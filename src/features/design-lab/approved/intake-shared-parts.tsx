'use client'
import { Browse } from './intake-browser'
import { TODAY } from '../lab-fixtures'
import { days, older } from './intake-model'

/** Remaining approved intake states, owned by the later build ticket. */
export function State({ state }: { state: 'paging' | 'retry' | 'saving' | 'archive' }) {
  return (
    <Browse
      state={state}
      initial={state === 'archive' ? older.date : state === 'saving' ? TODAY : days[1].date}
    />
  )
}
