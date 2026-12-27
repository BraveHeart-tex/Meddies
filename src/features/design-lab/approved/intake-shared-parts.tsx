'use client'
import { CalendarDays } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { LoadingSection, Skeleton } from '@/components/ui/skeleton'
import { Browse } from './intake-browser'
import { TODAY } from '../lab-fixtures'
import { days, older } from './intake-model'
import { Page, Failure } from './intake-parts'
export function State({
  state,
}: {
  state: 'empty' | 'loading' | 'failure' | 'paging' | 'retry' | 'saving' | 'archive'
}) {
  if (state === 'archive' || state === 'saving' || state === 'paging' || state === 'retry')
    return (
      <Browse
        state={state}
        initial={state === 'archive' ? older.date : state === 'saving' ? TODAY : days[1].date}
      />
    )
  return (
    <Page>
      {state === 'empty' ? (
        <EmptyState
          icon={CalendarDays}
          title="No doses taken yet"
          action={<Button size="lg">Log a dose</Button>}
        />
      ) : state === 'loading' ? (
        <LoadingSection label="Loading dose history" className="grid gap-5">
          <Skeleton className="h-7" />
          <Skeleton className="h-20 rounded-2xl" />
          <Skeleton className="h-76 rounded-2xl" />
        </LoadingSection>
      ) : (
        <Failure />
      )}
    </Page>
  )
}
