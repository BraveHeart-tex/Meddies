import { QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import { DoseActions } from '@/features/schedules/dose-actions'
import { useGroupDoseActions } from '@/features/schedules/group-dose-actions'
import type { DoseOccurrence } from '@/features/schedules/contract'
import { SchedulingClockProvider } from '@/features/schedules/scheduling-clock'
import type { UnscheduledDose } from '@/features/unscheduled-doses/contract'
import { UnscheduledDoseRow } from '@/features/unscheduled-doses/unscheduled-dose-row'
import { createQueryClient } from '@/lib/session-query-client'
import { doseDiscardButton } from './helpers/dose-forms'

// Each load of a form's chunk waits for the test to let it arrive or fail (#716), standing in
// for a slow, failed or offline chunk request. A failed load runs the factory again on retry.
const chunks = vi.hoisted(() => {
  type Load = { arrive: () => void; fail: () => void }
  const queue = () => {
    const loads: Load[] = []
    const wait = () =>
      new Promise<void>((resolve, reject) =>
        loads.push({ arrive: resolve, fail: () => reject(new Error('chunk')) }),
      )
    return { loads, wait }
  }
  return { taken: queue(), unscheduled: queue(), group: queue() }
})
vi.mock('@/features/schedules/taken-form', async (importOriginal) => {
  await chunks.taken.wait()
  return importOriginal()
})
vi.mock('@/features/schedules/group-dose-form', async (importOriginal) => {
  await chunks.group.wait()
  return importOriginal()
})
vi.mock('@/features/unscheduled-doses/unscheduled-dose-form', async (importOriginal) => {
  await chunks.unscheduled.wait()
  return importOriginal()
})

const online = vi.spyOn(navigator, 'onLine', 'get')
afterEach(() => online.mockReturnValue(true))
async function setOnline(value: boolean) {
  online.mockReturnValue(value)
  await act(async () => void fireEvent(window, new Event(value ? 'online' : 'offline')))
}
const settle = (load: () => void) => act(async () => load())

const medicine = { id: 'medicine', label: 'Magnesium', unit: 'tablet' as const, strength: null }
const dueAt = '2026-11-14T05:00:00.000Z'
const record = {
  outcome: 'Taken' as const,
  scheduleId: 'schedule',
  dueAt,
  takenAt: '2026-11-14T05:05:42.123Z',
  quantity: 1,
  revision: 4,
}
const base = { scheduleId: 'schedule', medicineId: 'medicine', dueAt, quantity: 1 }
const due: DoseOccurrence = { ...base, id: 'due', status: 'Not logged' }
const taken: DoseOccurrence = { ...base, id: 'taken', status: 'Taken', record }
const unscheduled: UnscheduledDose = {
  id: 'unscheduled',
  actionId: 'action',
  medicineId: 'medicine',
  takenAt: '2026-11-14T06:30:00.000Z',
  quantity: 1,
  outcome: 'Taken',
  revision: 0,
  removed: false,
}

function renderWith(children: React.ReactNode) {
  render(
    <QueryClientProvider client={createQueryClient()}>
      <SchedulingClockProvider serverNow="2026-11-14T07:00:00.000Z">
        {children}
      </SchedulingClockProvider>
    </QueryClientProvider>,
  )
  return userEvent.setup()
}

/** The open drawer's placeholders (Taken at, its offset line, Amount) and footer primary. */
function placeholder(drawer: HTMLElement) {
  const footer = drawer.querySelector<HTMLElement>('[data-slot="drawer-footer"]')
  const skeletons = drawer.querySelectorAll('[data-slot="skeleton"]')
  return { footer: within(footer as HTMLElement), skeletons }
}

const form = { name: `What you took: ${medicine.label}` }

// Catches a dose drawer that shows nothing, or no Save, before its form's chunk arrives; an
// offline drawer without Connect to save; a failed load with no retry; and no load again once
// the connection returns.
test('a dose drawer holds the Taken form’s place until it loads, offline and after a failure', async () => {
  const user = renderWith(
    <>
      <DoseActions dose={due} medicine={medicine} todayDate="2026-11-14" />
      <DoseActions dose={taken} medicine={medicine} todayDate="2026-11-14" />
    </>,
  )

  // Choosing I took it before the form loads: the rows' placeholders and a disabled Save.
  await user.click(screen.getByRole('button', { name: /^Record dose for Magnesium/ }))
  let drawer = screen.getByRole('dialog', { name: 'Magnesium' })
  await user.click(within(drawer).getByRole('button', { name: 'I took it' }))
  let view = placeholder(drawer)
  expect(view.skeletons).toHaveLength(3)
  expect(within(drawer).getByRole('status')).toHaveTextContent('Loading dose details')
  expect(view.footer.getByRole('button', { name: 'Save as taken' })).toBeDisabled()
  expect(within(drawer).queryByRole('group', form)).toBeNull()
  await user.keyboard('{Escape}')
  await user.click(doseDiscardButton(drawer))

  // A saved Taken dose opens on the same placeholders, with Save changes disabled.
  await user.click(screen.getByRole('button', { name: /^Review dose for Magnesium/ }))
  drawer = screen.getByRole('dialog', { name: 'Magnesium' })
  view = placeholder(drawer)
  expect(view.skeletons).toHaveLength(3)
  expect(view.footer.getByRole('button', { name: 'Save changes' })).toBeDisabled()

  // Known offline: Connect to save over the offline Alert, and a failed load keeps it.
  await setOnline(false)
  const connect = view.footer.getByRole('button', { name: 'Connect to save' })
  expect(connect).toBeDisabled()
  expect(connect).toHaveAccessibleDescription("You're offline. Reconnect to save.")
  const firstLoad = chunks.taken.loads.length
  await settle(() => chunks.taken.loads.at(-1)?.fail())
  expect(view.footer.getByRole('button', { name: 'Connect to save' })).toBeDisabled()

  // The connection returns: the form loads again, and that load fails online.
  await setOnline(true)
  expect(chunks.taken.loads).toHaveLength(firstLoad + 1)
  await settle(() => chunks.taken.loads.at(-1)?.fail())
  const retry = view.footer.getByRole('button', { name: 'Try again' })
  expect(retry).toHaveAccessibleDescription(
    "Couldn't load the dose details. Check your connection, then try again.",
  )

  // Try again loads it, and the review form replaces the placeholders.
  await user.click(retry)
  expect(chunks.taken.loads).toHaveLength(firstLoad + 2)
  expect(view.footer.getByRole('button', { name: 'Save changes' })).toBeDisabled()
  await settle(() => chunks.taken.loads.at(-1)?.arrive())
  expect(await within(drawer).findByRole('group', form)).toBeVisible()
  expect(placeholder(drawer).skeletons).toHaveLength(0)
  // Review has no footer until something differs.
  expect(drawer.querySelector('[data-slot="drawer-footer"]')).toBeNull()
})

// Catches the Unscheduled dose drawer showing only Remove dose before its form loads.
test('the Unscheduled dose drawer holds its form’s place until it loads', async () => {
  const user = renderWith(
    <ul>
      <UnscheduledDoseRow
        dose={unscheduled}
        medicine={medicine}
        today="2026-11-14"
        heading="h3"
        focusAfterRemove="doses"
      />
    </ul>,
  )
  await user.click(screen.getByRole('button', { name: /^Review dose for Magnesium taken at/ }))
  const drawer = screen.getByRole('dialog', { name: 'Magnesium' })
  const view = placeholder(drawer)
  expect(view.skeletons).toHaveLength(2) // no offset line without a scheduled time
  expect(view.footer.getByRole('button', { name: 'Save changes' })).toBeDisabled()
  expect(within(drawer).getByRole('button', { name: 'Remove dose' })).toBeEnabled()

  await setOnline(false)
  expect(view.footer.getByRole('button', { name: 'Connect to save' })).toHaveAccessibleDescription(
    "You're offline. Reconnect to save.",
  )
  await settle(() => chunks.unscheduled.loads.at(-1)?.fail())
  await setOnline(true)
  await settle(() => chunks.unscheduled.loads.at(-1)?.fail())
  await user.click(view.footer.getByRole('button', { name: 'Try again' }))
  await settle(() => chunks.unscheduled.loads.at(-1)?.arrive())
  expect(await within(drawer).findByRole('group', form)).toBeVisible()
  expect(placeholder(drawer).skeletons).toHaveLength(0)
  // Its review has no footer until something differs (#723).
  expect(drawer.querySelector('[data-slot="drawer-footer"]')).toBeNull()
  expect(within(drawer).getByRole('button', { name: 'Remove dose' })).toBeEnabled()
})

function GroupActions({ doses }: { doses: DoseOccurrence[] }) {
  const second = { ...medicine, id: 'second', label: 'Vitamin D' }
  const { trigger, drawer } = useGroupDoseActions(doses, [medicine, second], '2026-11-14')
  return (
    <>
      {trigger}
      {drawer}
    </>
  )
}

// Catches the group drawer opening nothing before its code loads, an offline shell without
// Connect to save, and a failed load with no retry that shows the form once loaded.
test('the group drawer opens at once and holds its form’s place until it loads', async () => {
  const user = renderWith(
    <GroupActions doses={[due, { ...due, id: 'second-due', medicineId: 'second' }]} />,
  )
  await user.click(screen.getByRole('button', { name: 'I took both' }))
  const drawer = screen.getByRole('dialog', { name: '2 doses' })
  let view = placeholder(drawer)
  expect(view.skeletons).toHaveLength(2) // Taken at and its offset line
  expect(within(drawer).getByRole('status')).toHaveTextContent('Loading dose details')
  expect(view.footer.getByRole('button', { name: 'Save both as taken' })).toBeDisabled()
  expect(within(drawer).queryByRole('group', { name: 'What you took: 2 doses' })).toBeNull()

  await setOnline(false)
  const connect = view.footer.getByRole('button', { name: 'Connect to save' })
  expect(connect).toBeDisabled()
  expect(connect).toHaveAccessibleDescription("You're offline. Reconnect to save.")
  await settle(() => chunks.group.loads.at(-1)?.fail())
  await setOnline(true)
  await settle(() => chunks.group.loads.at(-1)?.fail())
  const retry = view.footer.getByRole('button', { name: 'Try again' })
  expect(retry).toHaveAccessibleDescription(
    "Couldn't load the dose details. Check your connection, then try again.",
  )

  await user.click(retry)
  await settle(() => chunks.group.loads.at(-1)?.arrive())
  expect(await within(drawer).findByRole('group', { name: 'What you took: 2 doses' })).toBeVisible()
  view = placeholder(drawer)
  expect(view.skeletons).toHaveLength(0)
  expect(view.footer.getByRole('button', { name: 'Save both as taken' })).toBeEnabled()
  expect(screen.getByRole('dialog', { name: '2 doses' })).toBe(drawer)
})
