'use client'

import { useId, useState } from 'react'
import { AppShell } from '@/components/layout/app-shell'
import { ScreenStack } from '@/components/layout/screen-stack'
import { QuantityStepper } from '@/components/quantity-stepper'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Drawer, DrawerContent } from '@/components/ui/drawer'
import { ItemGroup } from '@/components/ui/item'
import { SchedulePanel } from '@/features/schedules/schedule-panel'
import { offsetLabel } from '@/features/schedules/taken-form'
import { TodayHeader } from '@/features/schedules/today-header'
import { formatQuantity, parseQuantity, unitName } from '@/lib/quantity-policy'
import { saveMessages } from '@/lib/save-messages'
import { cn } from '@/lib/utils'
import { FixtureQuery } from '../fixture-query'
import { NOW } from '../lab-fixtures'
import {
  dayTime,
  localOf,
  ReviewHeader,
  rowClass,
  RowTrigger,
  SaveProblem,
  savedAt,
  StatusLine,
  swipeIgnore,
  TimePanel,
} from './dose-review-a-parts'
import {
  reviewMedicine,
  routineFor,
  saved,
  type ReviewState,
  type TakenAt,
} from './dose-review-model'

function primaryLabel(save: ReviewState['save']) {
  if (save === 'saving') return 'Saving...'
  if (save === 'offline') return saveMessages.connectToSave
  if (save === 'unconfirmed') return 'Try saving changes again'
  return 'Save changes'
}

// An open row and its panel take a faint cream tint over the white card.
const openRow = 'bg-background/60'

/** The dose drawer's review of a recorded dose (Direction A, Fact rows). */
function ReviewDrawer({ initial }: { initial: ReviewState }) {
  const id = useId()
  const [timeOpen, setTimeOpen] = useState(initial.timeOpen ?? false)
  const [amountOpen, setAmountOpen] = useState(initial.amountOpen ?? false)
  const [takenAt, setTakenAt] = useState<TakenAt>(initial.takenAt ?? savedAt)
  const [quantity, setQuantity] = useState<string>(initial.quantity ?? saved.quantity)
  const saving = initial.save === 'saving'
  // A conflict keeps the rows read-only until she checks what's saved, as the drawer does now.
  const locked = saving || initial.save === 'conflict'
  const local = localOf(takenAt)
  const timeChanged = local !== saved.takenAt
  const amountChanged = parseQuantity(quantity) !== parseQuantity(saved.quantity)
  const changed = timeChanged || amountChanged
  const amount = parseQuantity(quantity) ?? 0

  function cancel() {
    setTakenAt(savedAt)
    setQuantity(saved.quantity)
    setTimeOpen(false)
    setAmountOpen(false)
  }

  const footer =
    initial.status === 'Taken' && changed ? (
      <>
        <SaveProblem save={initial.save} />
        <Button
          type="submit"
          form={`${id}-form`}
          size="drawer"
          className="mt-1.5 w-full whitespace-normal"
          disabled={saving || initial.save === 'offline' || initial.save === 'conflict'}
        >
          {primaryLabel(initial.save)}
        </Button>
        <Button type="button" variant="ghost" className="w-full" disabled={saving} onClick={cancel}>
          Cancel
        </Button>
      </>
    ) : undefined

  return (
    <Drawer open>
      <DrawerContent footer={footer}>
        <ReviewHeader saving={saving} />
        <StatusLine status={initial.status} save={initial.save} />
        {initial.status === 'Skipped' ? (
          <Button type="button" variant="outline" className="w-full">
            I took it instead
          </Button>
        ) : (
          <form
            id={`${id}-form`}
            noValidate
            aria-busy={saving}
            onSubmit={(event) => event.preventDefault()}
          >
            <fieldset disabled={locked} className="flex min-w-0 flex-col gap-3">
              <legend className="sr-only">What you took: {reviewMedicine.label}</legend>
              <Card className="gap-0 py-0">
                <ItemGroup className="gap-0 has-data-[size=sm]:gap-0">
                  <div role="listitem" className={cn(rowClass, timeOpen && openRow)}>
                    <RowTrigger
                      label="Taken at"
                      value={dayTime(local)}
                      caption={offsetLabel(local, saved.dueAt)}
                      changed={timeChanged}
                      open={timeOpen}
                      controls={`${id}-time-panel`}
                      disabled={locked}
                      onToggle={() => setTimeOpen(!timeOpen)}
                    />
                    {timeOpen && (
                      <TimePanel id={`${id}-time-panel`} takenAt={takenAt} onChange={setTakenAt} />
                    )}
                  </div>
                  <div
                    role="listitem"
                    className={cn(rowClass, 'flex items-center', amountOpen && openRow)}
                  >
                    {amountOpen ? (
                      <>
                        <RowTrigger
                          label="Amount"
                          changed={amountChanged}
                          open
                          controls={`${id}-amount`}
                          disabled={locked}
                          onToggle={() => setAmountOpen(false)}
                        />
                        <div {...swipeIgnore} className="ml-auto py-2 pr-3.5">
                          <QuantityStepper
                            id={`${id}-amount`}
                            label="Amount"
                            unit={reviewMedicine.unit}
                            value={quantity}
                            onValueChange={setQuantity}
                            disabled={locked}
                          />
                        </div>
                      </>
                    ) : (
                      <RowTrigger
                        label="Amount"
                        value={`${formatQuantity(amount, reviewMedicine.unit)} ${unitName(amount, reviewMedicine.unit)}`}
                        changed={amountChanged}
                        open={false}
                        controls={`${id}-amount`}
                        disabled={locked}
                        onToggle={() => setAmountOpen(true)}
                      />
                    )}
                  </div>
                </ItemGroup>
              </Card>
              {!changed && (
                <Button type="button" variant="ghost" className="w-full">
                  I skipped it instead
                </Button>
              )}
            </fieldset>
          </form>
        )}
      </DrawerContent>
    </Drawer>
  )
}

/** Today (`238·A1`) behind the dose drawer reviewing the 08:00 Magnesium in `state`. */
export function DoseReviewScreen({ state }: { state: ReviewState }) {
  return (
    <FixtureQuery {...routineFor(state.status)}>
      <AppShell current="/">
        <ScreenStack>
          <TodayHeader initialNow={NOW} />
          <SchedulePanel mode="today" initialNow={NOW} />
        </ScreenStack>
      </AppShell>
      <ReviewDrawer initial={state} />
    </FixtureQuery>
  )
}
