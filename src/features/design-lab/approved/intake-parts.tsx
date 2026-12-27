'use client'
import Link from 'next/link'
import { ChevronRight } from 'lucide-react'
import type { ReactNode } from 'react'
import { AppShell } from '@/components/layout/app-shell'
import { ScreenStack } from '@/components/layout/screen-stack'
import { Alert, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { MedicationBackRow } from '@/features/medicines/medication-sub-screen'
import { medicationRecordHref } from '@/features/medicines/routes'
import { historyHref } from '@/features/schedules/history-date-nav'
import { DoseStatusBadge } from '@/features/schedules/dose-status-badge'
import { formatTime, formatShortDay } from '@/lib/calendar-date'
import { FixtureQuery } from '../fixture-query'
import { magnesium, NOW, TODAY } from '../lab-fixtures'
import type { days } from './intake-model'

export function Page({ children, archived = false }: { children: ReactNode; archived?: boolean }) {
  return (
    <FixtureQuery now={NOW} medicines={[magnesium]}>
      <AppShell current="/medications">
        <ScreenStack>
          <MedicationBackRow href={medicationRecordHref(magnesium.id)}>
            {magnesium.label}, {magnesium.strength}
          </MedicationBackRow>
          <header>
            <h1 className="text-title font-extrabold">Dose history</h1>
            {archived && <p className="text-body-sm text-muted-foreground">Archived</p>}
          </header>
          {children}
        </ScreenStack>
      </AppShell>
    </FixtureQuery>
  )
}
export function Totals({ split = false }: { split?: boolean }) {
  return (
    <dl className="flex divide-x rounded-2xl border bg-card py-3 text-center">
      {['Today', 'Last 7 days', 'Last 30 days'].map((label, i) => (
        <div key={label} className="flex-1">
          <dt className="text-caption text-muted-foreground">{label}</dt>
          <dd className="font-extrabold tabular-nums">
            {[2, 6, split ? 7 : 8][i]} tablets
            {split && i === 2 && (
              <span className="block text-caption">
                (400 mg)
                <br />1 tablet (200 mg)
              </span>
            )}
          </dd>
        </div>
      ))}
    </dl>
  )
}
export function Rows({
  day,
  saving = false,
  split = false,
}: {
  day: (typeof days)[number]
  saving?: boolean
  split?: boolean
}) {
  return (
    <ul className="divide-y">
      {day.doses.map((dose, i) => (
        <li key={dose.takenAt}>
          <Link
            className="flex min-h-14 items-center gap-4 px-4 py-2 active:bg-accent"
            href={historyHref(dose.historyDate)}
          >
            <strong className="text-body-lg tabular-nums">{formatTime(dose.takenAt)}</strong>
            <span className="flex-1">
              1 tablet{split && ', ' + dose.strength}
              <span className="block text-caption text-muted-foreground">
                {dose.historyDate !== day.date
                  ? 'History for ' + formatShortDay(dose.historyDate, TODAY)
                  : dose.kind === 'scheduled'
                    ? 'Scheduled for ' + formatTime(dose.dueAt)
                    : 'Unscheduled'}
              </span>
              {saving && i === 0 && (
                <DoseStatusBadge
                  status="Taken"
                  pending={{ id: 'save', outcome: 'Taken', unconfirmed: true }}
                />
              )}
            </span>
            <ChevronRight className="size-5 text-muted-foreground" />
          </Link>
        </li>
      ))}
    </ul>
  )
}
export function Failure({ earlier = false }: { earlier?: boolean }) {
  return (
    <Alert variant="destructive">
      <AlertTitle>Couldn’t load {earlier ? 'earlier days' : 'dose history'}.</AlertTitle>
      <Button className="mt-2 justify-self-start" variant="outline">
        Try again
      </Button>
    </Alert>
  )
}
