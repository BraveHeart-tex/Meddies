'use client'

import { Calendar, Clock, Pill } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useMemo, useRef } from 'react'
import { quantityLabel } from '@/lib/quantity-policy'
import { Button, buttonVariants } from '@/components/ui/button'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { EmptyState } from '@/components/ui/empty-state'
import type { Medicine } from '@/features/medicines/contract'
import { useMedicines } from '@/features/medicines/queries'
import { medicationSetupHref, medicationsHref } from '@/features/medicines/routes'
import { istanbulDate, type DoseOccurrence, type Today } from './contract'
import type { DoseDrawerOpener } from './dose-actions'
import { DoneTodayLine, nextDoseSentence } from './done-today-line'
import { useGroupDoseActions } from './group-dose-actions'
import { NextDose } from './next-dose'
import { TodayDoseRow, todayRowClassName, UpNextBottom, UpNextTop } from './today-dose-row'
import { TodayDosesLoading } from './today-skeleton'
import { scheduleToday } from './occurrences'
import type { SchedulesRead } from './queries'
import { useScheduleNow } from './use-schedule-now'
import { doseSaveKey } from './dose-saves'
import { useDoseSaves } from './use-dose-outcome-mutation'
import type { UnscheduledDose } from '../unscheduled-doses/contract'
import { useUnscheduledDoses } from '../unscheduled-doses/queries'
import { UnscheduledDoseRow } from '../unscheduled-doses/unscheduled-dose-row'

type Row =
  | { kind: 'scheduled'; at: string; dose: DoseOccurrence }
  | { kind: 'unscheduled'; at: string; dose: UnscheduledDose }

/** Scheduled doses by due time and Unscheduled doses by taken time, in one order (241·A5). */
const rowsOf = (scheduled: DoseOccurrence[], unscheduled: UnscheduledDose[] = []): Row[] =>
  [
    ...scheduled.map((dose) => ({ kind: 'scheduled' as const, at: dose.dueAt, dose })),
    ...unscheduled.map((dose) => ({ kind: 'unscheduled' as const, at: dose.takenAt, dose })),
  ].sort((a, b) => a.at.localeCompare(b.at))

export function TodaySchedule({
  schedulesRead: { snapshot, loading, loadError, refreshFailed, refreshing, retry, ensureFresh },
  serverNow,
}: {
  schedulesRead: SchedulesRead
  /** The latest server scheduling time; the clock re-anchors on each new one. */
  serverNow: string
}) {
  const {
    medicines,
    loading: medicinesLoading,
    loadError: medicinesLoadError,
    refreshFailed: medicinesRefreshFailed,
    retry: retryMedicines,
  } = useMedicines()
  const medicinesError = medicinesLoadError || medicinesRefreshFailed
  const name = (id: string) =>
    medicines.find((medicine) => medicine.id === id)?.label ?? 'Medication'
  const now = useScheduleNow(serverNow)
  // Saves belong to the session, so their badges survive leaving Today (#127).
  const saves = useDoseSaves()
  // Saves with a conflict she hasn't checked, as one value so Today recomputes when it changes.
  const reviewing = saves
    .keys()
    .filter((key) => saves.get(key)?.needsReview)
    .join('\n')
  // Statuses follow the scheduling clock. Records cover the snapshot's date and the day before, so a new day
  // waits for its own read instead of inventing coverage.
  const today = useMemo(() => {
    if (!snapshot || istanbulDate(new Date(now)) !== snapshot.date) return null
    const awaitsReview = new Set(reviewing.split('\n'))
    return scheduleToday(
      snapshot.schedules,
      new Date(now),
      snapshot.records,
      snapshot.snoozes,
      (dose) => awaitsReview.has(doseSaveKey(dose)),
    )
  }, [snapshot, now, reviewing])
  // Never the next dose and never To log: Unscheduled doses sit in Logged (241·A5, A6).
  const unscheduled = useUnscheduledDoses(today?.date ?? '')
  const awaitingDay = snapshot !== undefined && today === null
  useEffect(() => {
    if (awaitingDay) ensureFresh()
  }, [awaitingDay, ensureFresh])
  const showLoading =
    loading || (awaitingDay && !refreshFailed) || (medicinesLoading && medicines.length === 0)
  const heroOpener = useRef<DoseDrawerOpener>(null)
  // A confirmed save announces itself with a Toast from DoseActions, and a reconciled one with the
  // already-saved Toast from the dose saves (371·A3); Today only returns focus to the row.
  function focusRow(dose: DoseOccurrence) {
    const heading = document.getElementById(`dose-${dose.id}`)
    const active = document.activeElement
    if (active === document.body || heading?.parentElement?.contains(active)) heading?.focus()
  }

  const medicineOf = ({ medicineId }: { medicineId: string }) =>
    medicines.find((medicine) => medicine.id === medicineId)
  const featured = today?.upNext
  // Doses due together leave their group for the Up next card; a single one stays in both.
  const together = today && today.upNextDoses.length > 1 ? today.upNextDoses : []
  const group = useGroupDoseActions(together, medicines, today?.date ?? '')
  const listed = today?.doses.filter((dose) => !together.includes(dose)) ?? []
  // A logged earlier-day dose is listed only while its conflict awaits review; it stays in To log.
  const earlier = (dose: DoseOccurrence) => istanbulDate(new Date(dose.dueAt)) < (today?.date ?? '')
  const groups = [
    { label: 'To log', rows: rowsOf(listed.filter((dose) => unresolved(dose) || earlier(dose))) },
    { label: 'Later today', rows: rowsOf(listed.filter((dose) => dose.status === 'Upcoming')) },
    {
      label: 'Logged',
      rows: rowsOf(
        listed.filter(
          (dose) => (dose.status === 'Taken' || dose.status === 'Skipped') && !earlier(dose),
        ),
        unscheduled,
      ),
    },
  ]
  const doseRow = (dose: DoseOccurrence, { date }: Today, upNext = false) => (
    <TodayDoseRow
      key={dose.id}
      dose={dose}
      medicine={medicineOf(dose)}
      date={date}
      upNext={upNext}
      opener={!upNext && dose.id === featured?.id ? heroOpener : undefined}
      onRecorded={() => focusRow(dose)}
    />
  )

  return (
    <section aria-labelledby="today-heading" className="flex flex-col gap-5">
      <h2 id="today-heading" tabIndex={-1} className="sr-only">
        Your doses
      </h2>
      {group.drawer}
      {showLoading && <TodayDosesLoading />}
      {medicinesError && (
        <Alert role={medicines.length === 0 ? 'alert' : 'status'}>
          <AlertDescription className="flex flex-col items-start gap-2 text-foreground">
            <p>
              {medicines.length === 0
                ? 'Couldn’t load medications. Check your connection.'
                : 'Couldn’t update medication details. Showing previously loaded details.'}
            </p>
            <Button variant="outline" onClick={retryMedicines}>
              Try again
            </Button>
          </AlertDescription>
        </Alert>
      )}
      {(loadError || refreshFailed) && (
        <Alert>
          <AlertDescription className="flex flex-col items-start gap-2 text-foreground">
            <p>
              {today
                ? 'Couldn’t update Today. Showing previously loaded details.'
                : 'Couldn’t load Today. Check your connection.'}
            </p>
            <Button variant="outline" disabled={refreshing} onClick={retry}>
              {refreshing ? 'Retrying…' : 'Try again'}
            </Button>
          </AlertDescription>
        </Alert>
      )}
      {today &&
        (!medicinesError || medicines.length > 0) &&
        (!medicinesLoading || medicines.length > 0) && (
          <>
            {featured && !together.length && (
              <NextDose
                dose={featured}
                pending={saves.pendingDose(doseSaveKey(featured))}
                date={today.date}
                medicine={medicineOf(featured)}
                name={name(featured.medicineId)}
                doseText={quantityLabel(featured.quantity, medicineOf(featured)?.unit ?? 'tablet')}
                onRecord={
                  medicineOf(featured) ? (outcome) => heroOpener.current?.open(outcome) : undefined
                }
              />
            )}
            <DoneTodayLine today={today} name={name} />
            {today.doses.length || unscheduled.length ? (
              <section aria-label="Today’s doses" className="flex flex-col gap-3.5">
                <ul aria-label="Today's doses" className="flex flex-col gap-2.5">
                  {/* One keyed array: a dose that changes place keeps its row and open drawer. */}
                  {[
                    ...(together.length
                      ? [
                          <UpNextTop key="up-next-top" dose={together[0]} date={today.date} />,
                          ...together.map((dose) => doseRow(dose, today, true)),
                          <UpNextBottom key="up-next-bottom">{group.trigger}</UpNextBottom>,
                        ]
                      : []),
                    ...groups.flatMap((group) =>
                      group.rows.length
                        ? [
                            <li
                              key={group.label}
                              role="presentation"
                              className="px-1 pt-2.5 first:pt-0"
                            >
                              <h3 className="text-heading font-extrabold">
                                {group.label} · {group.rows.length}
                              </h3>
                            </li>,
                            ...group.rows.map((row) =>
                              row.kind === 'scheduled' ? (
                                doseRow(row.dose, today)
                              ) : (
                                <UnscheduledDoseRow
                                  key={row.dose.id}
                                  dose={row.dose}
                                  medicine={medicineOf(row.dose)}
                                  today={today.date}
                                  heading="h4"
                                  className={todayRowClassName}
                                  focusAfterRemove="today-heading"
                                />
                              ),
                            ),
                          ]
                        : [],
                    ),
                  ]}
                </ul>
              </section>
            ) : (
              <TodayEmptyState
                medicines={medicines}
                hasSchedules={!!snapshot?.schedules.length}
                today={today}
                name={name}
              />
            )}
          </>
        )}
      {!loadError && !refreshFailed && (
        <Button variant="ghost" className="self-center" disabled={refreshing} onClick={retry}>
          {refreshing && !loading ? 'Refreshing…' : 'Refresh Today'}
        </Button>
      )}
    </section>
  )
}

function TodayEmptyState({
  medicines,
  hasSchedules,
  today: { next, date },
  name,
}: {
  medicines: Medicine[]
  hasSchedules: boolean
  today: Today
  name: (medicineId: string) => string
}) {
  if (medicines.length === 0)
    return (
      <EmptyState
        icon={Pill}
        title="No medications yet"
        action={
          <Link href={medicationsHref({ mode: 'add' })} className={buttonVariants({ size: 'lg' })}>
            Add medication
          </Link>
        }
      />
    )
  if (!hasSchedules) {
    const [only] = medicines
    const single = medicines.length === 1
    return (
      <EmptyState
        icon={Clock}
        title="No scheduled doses"
        body="You can log a dose from Medications."
        action={
          <Link
            href={single ? medicationSetupHref(only.id) : medicationsHref({ mode: 'list' })}
            className={buttonVariants({ size: 'lg' })}
          >
            {single ? 'Set schedule' : 'Open Medications'}
          </Link>
        }
      />
    )
  }
  return (
    <EmptyState
      icon={Calendar}
      title="No doses scheduled today"
      body={next ? nextDoseSentence(next, date, name) : undefined}
    />
  )
}

const unresolved = (dose: DoseOccurrence) =>
  dose.status === 'Due now' || dose.status === 'Not logged'
