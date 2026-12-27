import type { DoseHistoryDose } from '@/features/dose-history/contract'
import { magnesiumSchedule, TODAY } from '../lab-fixtures'
import { shiftDate } from '@/lib/calendar-date'

export const yesterday = shiftDate(TODAY, -1)
function dose(
  date: string,
  time: string,
  due?: string,
  historyDate = date,
  strength = '400 mg',
): DoseHistoryDose {
  const fields = {
    historyDate,
    takenAt: date + 'T' + time + ':00+03:00',
    quantity: 1,
    revision: 1,
    unit: 'tablet',
    strength,
  }
  return due
    ? {
        ...fields,
        kind: 'scheduled',
        scheduleId: magnesiumSchedule.id,
        dueAt: historyDate + 'T' + due + ':00+03:00',
      }
    : { ...fields, kind: 'unscheduled', id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' }
}
export const days = [
  { date: TODAY, doses: [dose(TODAY, '08:12', '08:00'), dose(TODAY, '00:30', '20:00', yesterday)] },
  { date: yesterday, doses: [dose(yesterday, '13:40'), dose(yesterday, '08:05', '08:00')] },
  ...[3, 5].map((offset) => {
    const date = shiftDate(TODAY, -offset)
    return { date, doses: [dose(date, '08:10', '08:00')] }
  }),
]
export const older = {
  date: '2026-10-23',
  doses: [dose('2026-10-23', '12:10'), dose('2026-10-23', '07:20', undefined, undefined, '200 mg')],
}
