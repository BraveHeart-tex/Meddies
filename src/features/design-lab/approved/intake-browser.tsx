'use client'
import { useState } from 'react'
import { Calendar } from '@/components/ui/calendar'
import { calendarDay, dateValue, formatLongDay } from '@/lib/calendar-date'
import { TODAY } from '../lab-fixtures'
import { days, older } from './intake-model'
import { Page, Rows, Totals, Failure } from './intake-parts'

export function Browse({
  initial = TODAY,
  state,
}: {
  initial?: string
  state?: 'archive' | 'paging' | 'retry' | 'saving'
}) {
  const [selected, select] = useState(initial)
  const archived = state === 'archive'
  const records = [...days, older]
  const day = records.find((d) => d.date === selected)
  return (
    <Page archived={archived}>
      <section className="flex flex-col gap-3">
        <p className="flex flex-wrap items-baseline justify-between">
          <span className="font-bold">Last taken today at 08:12</span>
          <strong className="text-heading">1 tablet</strong>
        </p>
        <Totals split={archived} />
      </section>
      <section className="grid gap-3">
        <Calendar
          className="rounded-2xl border"
          classNames={{
            root: 'w-full',
            month: 'flex w-full flex-col',
            week: 'flex w-full',
            day: 'relative flex flex-1 justify-center',
          }}
          mode="single"
          today={calendarDay(TODAY)}
          defaultMonth={calendarDay(selected)}
          selected={calendarDay(selected)}
          endMonth={calendarDay(TODAY)}
          showOutsideDays={false}
          disabled={{ after: calendarDay(TODAY) }}
          modifiers={{ taken: records.map((d) => calendarDay(d.date)) }}
          modifiersClassNames={{
            taken:
              '[&_button]:after:absolute [&_button]:after:bottom-1 [&_button]:after:size-1.5 [&_button]:after:rounded-full [&_button]:after:bg-current',
          }}
          required
          onMonthChange={(month) => {
            const first = dateValue(month)
            select(
              records.find((record) => record.date.startsWith(first.slice(0, 7)))?.date ?? first,
            )
          }}
          onSelect={(value) => select(dateValue(value))}
        />
        {state === 'paging' && (
          <p role="status" className="text-center text-body-sm">
            Loading earlier days…
          </p>
        )}
        {state === 'retry' && <Failure earlier />}
      </section>
      <section aria-live="polite">
        <h2 className="mb-2 flex flex-wrap items-baseline justify-between text-heading">
          {selected === TODAY ? 'Today' : formatLongDay(selected, TODAY)}
          {day && selected !== TODAY && day !== older && (
            <span className="text-body-sm">
              {day.doses.length === 1 ? '1 tablet' : '2 tablets'}
            </span>
          )}
        </h2>
        {day === older && <p className="mb-2 text-body-sm">1 tablet (400 mg), 1 tablet (200 mg)</p>}
        {day ? (
          <div className="rounded-2xl border bg-card">
            <Rows
              day={day}
              saving={state === 'saving' && selected === TODAY}
              split={day === older}
            />
          </div>
        ) : (
          <p className="text-muted-foreground">No doses recorded as taken.</p>
        )}
      </section>
    </Page>
  )
}
