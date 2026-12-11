import type { QueryClient } from '@tanstack/react-query'
import { sessionSaves } from '@/lib/session-saves'
import { toast } from '@/components/ui/toast'
import { formatShortDay, formatTime } from '@/lib/calendar-date'
import type { Clock } from './anchored-clock'
import { istanbulDate, type DoseOutcomeRecord } from './contract'
import { outcomeConfirmation } from './dose-confirmation'
import { doseSaveKey, doseSaves, type DoseCommand } from './dose-saves'
import type { GroupDoseDraft } from './group-dose-actions'

/** One request per occurrence; a single receipt counts only this Save's confirmed results. */
export async function saveGroupDoses(
  client: QueryClient,
  draft: GroupDoseDraft,
  commands: Record<string, DoseCommand>,
  clock: Clock,
  onRecorded: (id: string, record: DoseOutcomeRecord) => void,
) {
  const saves = doseSaves(client)
  const today = () => istanbulDate(clock.now())
  const confirmed: { id: string; record: DoseOutcomeRecord }[] = []
  await Promise.all(
    draft.members.map(async ({ dose, medicine }) => {
      const command = commands[dose.id]
      if (!command) return
      await saves.submit(doseSaveKey(dose), {
        dose,
        medicine,
        command,
        today,
        now: () => clock.now(),
        correction: null,
        receiptOwner: 'request',
        form: { values: { ...draft.time, quantity: draft.amounts[dose.id] }, now: draft.now! },
        onRecorded(record) {
          confirmed.push({ id: dose.id, record })
          onRecorded(dose.id, record)
        },
      })
    }),
  )
  if (!confirmed.length || !sessionSaves(client).active) return
  const { id, record } = confirmed[0]
  const medicine = draft.members.find(({ dose }) => dose.id === id)!.medicine
  const reference = today()
  const day = (instant: string) => istanbulDate(new Date(instant))
  const dueDay =
    day(record.dueAt) === reference ? '' : ` on ${formatShortDay(day(record.dueAt), reference)}`
  const takenDay =
    record.outcome === 'Taken' && day(record.takenAt) !== day(record.dueAt)
      ? ` on ${formatShortDay(day(record.takenAt), reference)}`
      : ''
  toast.add({
    title:
      confirmed.length === 1
        ? outcomeConfirmation({ ...medicine, previous: 'Due now', record, today: reference })
        : `${confirmed.length} doses ${formatTime(record.dueAt)}${dueDay}${record.outcome === 'Taken' ? ` · Taken at ${formatTime(record.takenAt)}${takenDay}` : ' Skipped'}`,
    type: record.outcome === 'Taken' ? 'success' : 'skipped',
  })
}
