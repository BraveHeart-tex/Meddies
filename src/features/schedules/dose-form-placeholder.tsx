'use client'

import { useId } from 'react'
import { InfoIcon } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { LoadingSection, Skeleton } from '@/components/ui/skeleton'
import type { DeferredLoad } from '@/lib/deferred-component'
import { saveMessages } from '@/lib/save-messages'
import { useKnownOffline } from '@/lib/use-known-offline'
import { PinnedActions, type ActionsSlot } from './pinned-actions'

/**
 * A dose form's place while its code loads (#716): the Taken at and Amount rows at their loaded
 * height with static placeholders for their values, and the form's primary, disabled, in the
 * drawer's footer. Known offline the primary reads Connect to save over the offline Alert; a load
 * that failed online says so with Try again in the primary's place.
 */
export function DoseFormPlaceholder({
  slot,
  label,
  offset = false,
  failed,
  retry,
}: DeferredLoad & {
  slot: ActionsSlot
  label: string
  /** Taken at shows its offset from the scheduled time under the time. */
  offset?: boolean
}) {
  const offline = useKnownOffline()
  return (
    <LoadingSection label={offline || failed ? '' : 'Loading dose details'} className="basis-full">
      <Card aria-hidden="true" className="gap-0 py-0">
        <TakenAtPlaceholder offset={offset} />
        <div className="flex min-h-15 items-center justify-between gap-3 py-1.5 pr-3.5 pl-4">
          <span className="font-extrabold">Amount</span>
          <Skeleton className="h-11 w-44 rounded-xl" />
        </div>
      </Card>
      <PinnedActions slot={slot}>
        <PlaceholderPrimary label={label} failed={failed} retry={retry} />
      </PinnedActions>
    </LoadingSection>
  )
}

/** The Taken at row at its loaded height, a static placeholder for its time and offset. */
export function TakenAtPlaceholder({ offset }: { offset: boolean }) {
  return (
    <div className="flex min-h-15 items-center gap-3 border-b py-2.5 pr-3.5 pl-4">
      <span className="flex-1 font-extrabold">Taken at</span>
      <span className="flex flex-col items-end gap-0.5">
        <span className="flex h-[1lh] items-center">
          <Skeleton className="h-4 w-24 rounded-md" />
        </span>
        {offset && (
          <span className="flex h-[1lh] items-center text-label">
            <Skeleton className="h-3 w-28 rounded-md" />
          </span>
        )}
      </span>
    </div>
  )
}

/**
 * A loading form's primary, disabled: known offline, Connect to save over the offline Alert; a
 * load that failed online, Try again under its Alert.
 */
export function PlaceholderPrimary({ label, failed, retry }: DeferredLoad & { label: string }) {
  const id = useId()
  const offline = useKnownOffline()
  return (
    <>
      {offline ? (
        <Alert id={id}>
          <InfoIcon aria-hidden="true" />
          <AlertDescription>{saveMessages.offline} Reconnect to save.</AlertDescription>
        </Alert>
      ) : (
        failed && (
          <Alert id={id} variant="destructive">
            <AlertTitle>Couldn&apos;t load the dose details.</AlertTitle>
            <AlertDescription>Check your connection, then try again.</AlertDescription>
          </Alert>
        )
      )}
      <Button
        type="button"
        size="drawer"
        className="w-full whitespace-normal"
        disabled={offline || !failed}
        aria-describedby={offline || failed ? id : undefined}
        onClick={retry}
      >
        {offline ? saveMessages.connectToSave : failed ? 'Try again' : label}
      </Button>
    </>
  )
}
