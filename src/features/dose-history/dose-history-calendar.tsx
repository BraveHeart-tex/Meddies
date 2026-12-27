'use client'

import type { UseInfiniteQueryResult, InfiniteData } from '@tanstack/react-query'
import { useSearchParams } from 'next/navigation'
import { useEffect, useState, type ReactNode } from 'react'
import { Alert, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Calendar } from '@/components/ui/calendar'
import { calendarDay, dateValue, formatLongDay } from '@/lib/calendar-date'
import type { DoseHistory } from './contract'
import type { ShownDay } from './view'

/** A cursor is exclusive: reaching day one covers the entire requested month. */
export function monthCovered(pages: readonly DoseHistory[], month: string) {
  const last = pages.at(-1)
  return !!last && (!last.before || last.before <= `${month.slice(0, 7)}-01`)
}

/** Keep the loaded day until month coverage can choose the latest intake or an empty day. */
export function DoseHistoryCalendar({
  today,
  days,
  read,
  renderDay,
}: {
  today: string
  days: ShownDay[]
  read: UseInfiniteQueryResult<InfiniteData<DoseHistory, unknown>, Error>
  renderDay: (day: ShownDay) => ReactNode
}) {
  const params = useSearchParams()
  const restored = params.get('doseDate')
  const initial =
    restored &&
    /^\d{4}-\d{2}-\d{2}$/.test(restored) &&
    restored <= today &&
    dateValue(calendarDay(restored)) === restored
      ? restored
      : today
  const [month, setMonth] = useState(initial.slice(0, 7) + '-01')
  const [selected, select] = useState<string | null>(initial)
  const [retained, retain] = useState<string | null>(initial)
  const covered = monthCovered(read.data?.pages ?? [], month)
  const { fetchNextPage, isFetching, isFetchNextPageError, hasNextPage } = read

  useEffect(() => {
    if (!covered && hasNextPage && !isFetching && !isFetchNextPageError) void fetchNextPage()
  }, [covered, hasNextPage, isFetching, isFetchNextPageError, fetchNextPage])

  const chosen =
    selected ??
    (covered
      ? (days.find((day) => day.date.startsWith(month.slice(0, 7)))?.date ?? month)
      : retained)
  useEffect(() => {
    if (!chosen) return
    const url = new URL(window.location.href)
    url.searchParams.set('doseDate', chosen)
    window.history.replaceState(window.history.state, '', url)
  }, [chosen])
  const day = days.find((day) => day.date === chosen)

  return (
    <>
      <section className="grid gap-3" aria-label="Dose calendar">
        <Calendar
          className="rounded-2xl border"
          classNames={{
            root: 'w-full',
            month: 'flex w-full flex-col',
            week: 'flex w-full',
            day: 'relative flex flex-1 justify-center',
          }}
          mode="single"
          today={calendarDay(today)}
          month={calendarDay(month)}
          selected={chosen ? calendarDay(chosen) : undefined}
          endMonth={calendarDay(today)}
          showOutsideDays={false}
          disabled={{ after: calendarDay(today) }}
          modifiers={{ taken: days.map((item) => calendarDay(item.date)) }}
          modifiersClassNames={{
            taken:
              '[&_button]:after:absolute [&_button]:after:bottom-1 [&_button]:after:size-1.5 [&_button]:after:rounded-full [&_button]:after:bg-current',
          }}
          required
          onMonthChange={(value) => {
            retain(chosen)
            setMonth(dateValue(value).slice(0, 7) + '-01')
            select(null)
          }}
          onSelect={(value) => select(dateValue(value))}
        />
        {!covered && !isFetchNextPageError && (
          <p role="status" className="text-center text-body-sm">
            Loading earlier days…
          </p>
        )}
        {!covered && isFetchNextPageError && (
          <Alert variant="destructive">
            <AlertTitle>Couldn’t load earlier days.</AlertTitle>
            <Button
              variant="outline"
              className="mt-2 justify-self-start"
              disabled={isFetching}
              onClick={() => void fetchNextPage()}
            >
              Try again
            </Button>
          </Alert>
        )}
      </section>
      <section
        key={chosen}
        aria-live="polite"
        className="motion-safe:animate-in motion-safe:fade-in motion-safe:duration-150"
      >
        {day
          ? renderDay(day)
          : chosen && (
              <section aria-label={formatLongDay(chosen, today)}>
                <h3 className="mb-2 text-heading">
                  {chosen === today ? 'Today' : formatLongDay(chosen, today)}
                </h3>
                {covered && <p className="text-muted-foreground">No doses recorded as taken.</p>}
              </section>
            )}
      </section>
    </>
  )
}
